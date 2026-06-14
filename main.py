import os
import random
from datetime import datetime
from typing import Dict, Set, List, Optional
from fastapi import FastAPI, WebSocket, WebSocketDisconnect, Depends, HTTPException, status, Header
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

import database
import auth

app = FastAPI(title="Collaborative Board API")

# Initialize database schema
database.init_db()

# --- WebSocket Connection Manager ---

class ConnectionManager:
    def __init__(self):
        # Maps project_id (int) -> set of WebSockets
        self.project_connections: Dict[int, Set[WebSocket]] = {}
        # Maps user_id (int) -> set of WebSockets
        self.user_connections: Dict[int, Set[WebSocket]] = {}

    async def connect(self, websocket: WebSocket, user_id: int, project_ids: List[int]):
        await websocket.accept()
        
        # Track by User ID
        if user_id not in self.user_connections:
            self.user_connections[user_id] = set()
        self.user_connections[user_id].add(websocket)
        
        # Track by Project IDs
        for pid in project_ids:
            if pid not in self.project_connections:
                self.project_connections[pid] = set()
            self.project_connections[pid].add(websocket)

    def disconnect(self, websocket: WebSocket, user_id: int, project_ids: List[int]):
        # Remove from User ID mapping
        if user_id in self.user_connections:
            self.user_connections[user_id].discard(websocket)
            if not self.user_connections[user_id]:
                del self.user_connections[user_id]
                
        # Remove from Projects mapping
        for pid in project_ids:
            if pid in self.project_connections:
                self.project_connections[pid].discard(websocket)
                if not self.project_connections[pid]:
                    del self.project_connections[pid]

    async def send_to_user(self, user_id: int, message: dict):
        if user_id in self.user_connections:
            # We create a list to prevent "set size changed during iteration" errors
            for connection in list(self.user_connections[user_id]):
                try:
                    await connection.send_json(message)
                except Exception:
                    pass

    async def broadcast_to_project(self, project_id: int, message: dict):
        if project_id in self.project_connections:
            for connection in list(self.project_connections[project_id]):
                try:
                    await connection.send_json(message)
                except Exception:
                    pass

manager = ConnectionManager()

# --- Request Models ---

class UserRegister(BaseModel):
    email: str
    password: str
    full_name: str

class UserLogin(BaseModel):
    email: str
    password: str

class ProjectCreate(BaseModel):
    name: str
    description: Optional[str] = ""

class MemberAdd(BaseModel):
    email: str

class TaskCreate(BaseModel):
    title: str
    description: Optional[str] = ""
    status: Optional[str] = "todo"
    priority: Optional[str] = "medium"
    due_date: Optional[str] = None
    assignee_id: Optional[int] = None

class TaskUpdate(BaseModel):
    title: str
    description: Optional[str] = ""
    status: str
    priority: str
    due_date: Optional[str] = None
    assignee_id: Optional[int] = None

class TaskStatusUpdate(BaseModel):
    status: str

class CommentCreate(BaseModel):
    content: str

# --- Helper notification system ---

async def create_and_send_notification(user_id: int, content: str):
    """Saves notification in database and attempts to push to active WebSocket."""
    notif_id = database.create_notification(user_id, content)
    now_iso = datetime.utcnow().isoformat()
    await manager.send_to_user(user_id, {
        "type": "notification",
        "data": {
            "id": notif_id,
            "user_id": user_id,
            "content": content,
            "read": 0,
            "created_at": now_iso
        }
    })

# --- WebSocket Route ---

@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket, token: str = None):
    if not token:
        await websocket.close(code=1008)
        return
        
    user = database.get_user_by_session_token(token)
    if not user:
        await websocket.close(code=1008)
        return
        
    user_id = user["id"]
    # Get current subscribed project channels
    projects = database.get_user_projects(user_id)
    project_ids = [p["id"] for p in projects]
    
    await manager.connect(websocket, user_id, project_ids)
    
    try:
        while True:
            # Keep the websocket open and listen for pings or incoming calls
            data = await websocket.receive_text()
            # If the user requested a ping-pong
            if data == "ping":
                await websocket.send_text("pong")
    except WebSocketDisconnect:
        manager.disconnect(websocket, user_id, project_ids)

# --- Authentication Routes ---

@app.post("/api/auth/register")
def register(user_data: UserRegister):
    # Select a random beautiful profile avatar color
    colors = [
        "hsl(210, 75%, 55%)", # Ocean Blue
        "hsl(142, 60%, 45%)", # Emerald
        "hsl(270, 65%, 60%)", # Violet
        "hsl(35, 85%, 50%)",  # Orange
        "hsl(330, 70%, 55%)", # Raspberry
        "hsl(180, 65%, 40%)", # Teal
    ]
    avatar_color = random.choice(colors)
    
    hashed = auth.hash_password(user_data.password)
    user_id = database.create_user(user_data.email, hashed, user_data.full_name, avatar_color)
    if not user_id:
        raise HTTPException(status_code=400, detail="An account with this email already exists.")
        
    # Generate session directly after registration
    token = auth.start_user_session(user_id)
    user = database.get_user_by_id(user_id)
    return {"token": token, "user": user}

@app.post("/api/auth/login")
def login(login_data: UserLogin):
    user = database.get_user_by_email(login_data.email)
    if not user or not auth.verify_password(login_data.password, user["hashed_password"]):
        raise HTTPException(status_code=401, detail="Invalid email or password.")
        
    token = auth.start_user_session(user["id"])
    profile = {
        "id": user["id"],
        "email": user["email"],
        "full_name": user["full_name"],
        "avatar_color": user["avatar_color"]
    }
    return {"token": token, "user": profile}

@app.get("/api/auth/me")
def me(current_user: dict = Depends(auth.get_current_user)):
    return current_user

@app.post("/api/auth/logout")
def logout(authorization: str = Header(None)):
    if authorization and authorization.startswith("Bearer "):
        token = authorization.split(" ")[1]
        database.delete_session(token)
    return {"status": "success"}

# --- Project Routes ---

@app.get("/api/projects")
def get_projects(current_user: dict = Depends(auth.get_current_user)):
    return database.get_user_projects(current_user["id"])

@app.post("/api/projects")
def create_project(proj_data: ProjectCreate, current_user: dict = Depends(auth.get_current_user)):
    project_id = database.create_project(proj_data.name, proj_data.description, current_user["id"])
    if not project_id:
        raise HTTPException(status_code=500, detail="Failed to create project.")
    return database.get_project(project_id)

@app.get("/api/projects/{project_id}")
def get_project_details(project_id: int, current_user: dict = Depends(auth.get_current_user)):
    if not database.is_project_member(project_id, current_user["id"]):
        raise HTTPException(status_code=403, detail="Access denied to this project.")
        
    project = database.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found.")
        
    members = database.get_project_members(project_id)
    tasks = database.get_project_tasks(project_id)
    
    return {
        "project": project,
        "members": members,
        "tasks": tasks
    }

@app.post("/api/projects/{project_id}/members")
async def add_project_member(project_id: int, member_data: MemberAdd, current_user: dict = Depends(auth.get_current_user)):
    # Only existing members can add others
    if not database.is_project_member(project_id, current_user["id"]):
        raise HTTPException(status_code=403, detail="Access denied.")
        
    project = database.get_project(project_id)
    invitee = database.get_user_by_email(member_data.email)
    if not invitee:
        raise HTTPException(status_code=404, detail="User with this email not found.")
        
    success = database.add_project_member(project_id, invitee["id"], "member")
    if not success:
        raise HTTPException(status_code=400, detail="User is already a member of this project.")
        
    # Notify invitee in real time
    await create_and_send_notification(
        invitee["id"], 
        f"{current_user['full_name']} added you to the project: {project['name']}"
    )
    
    # Broadcast member list update to the project
    members = database.get_project_members(project_id)
    await manager.broadcast_to_project(project_id, {
        "type": "members_updated",
        "project_id": project_id,
        "data": members
    })
    
    return {"status": "success", "members": members}

@app.delete("/api/projects/{project_id}/members/{user_id}")
async def remove_project_member(project_id: int, user_id: int, current_user: dict = Depends(auth.get_current_user)):
    # Owner verification or self-leave
    project = database.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found.")
        
    if current_user["id"] != project["owner_id"] and current_user["id"] != user_id:
        raise HTTPException(status_code=403, detail="You do not have permission to remove this member.")
        
    if user_id == project["owner_id"]:
        raise HTTPException(status_code=400, detail="The owner cannot be removed from the project.")
        
    database.remove_project_member(project_id, user_id)
    
    # Notify user they were removed
    await create_and_send_notification(
        user_id, 
        f"You were removed or left the project: {project['name']}"
    )
    
    # Broadcast update
    members = database.get_project_members(project_id)
    await manager.broadcast_to_project(project_id, {
        "type": "members_updated",
        "project_id": project_id,
        "data": members
    })
    
    return {"status": "success"}

@app.delete("/api/projects/{project_id}")
async def delete_project(project_id: int, current_user: dict = Depends(auth.get_current_user)):
    project = database.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found.")
        
    if project["owner_id"] != current_user["id"]:
        raise HTTPException(status_code=403, detail="Only the project owner can delete this project.")
        
    # Get members to notify them
    members = database.get_project_members(project_id)
    
    # Delete from database. DB cascade will handle tasks, comments, members, etc.
    conn = database.get_db()
    cursor = conn.cursor()
    cursor.execute("DELETE FROM projects WHERE id = ?", (project_id,))
    conn.commit()
    conn.close()
    
    # Send notifications to members
    for m in members:
        if m["id"] != current_user["id"]:
            await create_and_send_notification(
                m["id"],
                f"The project '{project['name']}' was deleted by the owner."
            )
            
    # Broadcast members list empty to force redirection
    await manager.broadcast_to_project(project_id, {
        "type": "members_updated",
        "project_id": project_id,
        "data": []
    })
    
    return {"status": "success"}

# --- Task Routes ---

@app.post("/api/projects/{project_id}/tasks")
async def create_task(project_id: int, task_data: TaskCreate, current_user: dict = Depends(auth.get_current_user)):
    if not database.is_project_member(project_id, current_user["id"]):
        raise HTTPException(status_code=403, detail="Access denied.")
        
    task_id = database.create_task(
        project_id, task_data.title, task_data.description, 
        task_data.status, task_data.priority, task_data.due_date, 
        task_data.assignee_id, current_user["id"]
    )
    
    task = database.get_task(task_id)
    
    # Notify Assignee if they are not the creator
    if task["assignee_id"] and task["assignee_id"] != current_user["id"]:
        project = database.get_project(project_id)
        await create_and_send_notification(
            task["assignee_id"],
            f"{current_user['full_name']} assigned you task: {task['title']} in {project['name']}"
        )
        
    # Broadcast task creation to the project channel
    await manager.broadcast_to_project(project_id, {
        "type": "task_created",
        "project_id": project_id,
        "data": task
    })
    
    return task

@app.put("/api/tasks/{task_id}")
async def update_task(task_id: int, task_data: TaskUpdate, current_user: dict = Depends(auth.get_current_user)):
    old_task = database.get_task(task_id)
    if not old_task:
        raise HTTPException(status_code=404, detail="Task not found.")
        
    if not database.is_project_member(old_task["project_id"], current_user["id"]):
        raise HTTPException(status_code=403, detail="Access denied.")
        
    success = database.update_task(
        task_id, task_data.title, task_data.description,
        task_data.status, task_data.priority, task_data.due_date,
        task_data.assignee_id
    )
    
    if not success:
        raise HTTPException(status_code=500, detail="Failed to update task.")
        
    updated_task = database.get_task(task_id)
    project = database.get_project(updated_task["project_id"])
    
    # Notify new assignee if changed and is not the current editor
    if updated_task["assignee_id"] != old_task["assignee_id"]:
        if updated_task["assignee_id"] and updated_task["assignee_id"] != current_user["id"]:
            await create_and_send_notification(
                updated_task["assignee_id"],
                f"You were assigned to: {updated_task['title']} in {project['name']}"
            )
            
    # Broadcast update to project board
    await manager.broadcast_to_project(updated_task["project_id"], {
        "type": "task_updated",
        "project_id": updated_task["project_id"],
        "data": updated_task
    })
    
    return updated_task

@app.put("/api/tasks/{task_id}/status")
async def update_task_status(task_id: int, status_data: TaskStatusUpdate, current_user: dict = Depends(auth.get_current_user)):
    task = database.get_task(task_id)
    if not task:
        raise HTTPException(status_code=404, detail="Task not found.")
        
    if not database.is_project_member(task["project_id"], current_user["id"]):
        raise HTTPException(status_code=403, detail="Access denied.")
        
    database.update_task_status(task_id, status_data.status)
    updated_task = database.get_task(task_id)
    
    # Broadcast updated task to board
    await manager.broadcast_to_project(updated_task["project_id"], {
        "type": "task_updated",
        "project_id": updated_task["project_id"],
        "data": updated_task
    })
    
    return updated_task

@app.delete("/api/tasks/{task_id}")
async def delete_task(task_id: int, current_user: dict = Depends(auth.get_current_user)):
    task = database.get_task(task_id)
    if not task:
        raise HTTPException(status_code=404, detail="Task not found.")
        
    if not database.is_project_member(task["project_id"], current_user["id"]):
        raise HTTPException(status_code=403, detail="Access denied.")
        
    database.delete_task(task_id)
    
    # Broadcast deletion
    await manager.broadcast_to_project(task["project_id"], {
        "type": "task_deleted",
        "project_id": task["project_id"],
        "data": {"task_id": task_id}
    })
    
    return {"status": "success"}

# --- Comment Routes ---

@app.post("/api/tasks/{task_id}/comments")
async def add_comment(task_id: int, comment_data: CommentCreate, current_user: dict = Depends(auth.get_current_user)):
    task = database.get_task(task_id)
    if not task:
        raise HTTPException(status_code=404, detail="Task not found.")
        
    if not database.is_project_member(task["project_id"], current_user["id"]):
        raise HTTPException(status_code=403, detail="Access denied.")
        
    comment_id = database.create_comment(task_id, current_user["id"], comment_data.content)
    
    # Fetch full comment detail with author attributes
    comments = database.get_task_comments(task_id)
    new_comment = next(c for c in comments if c["id"] == comment_id)
    
    # Send notifications to task assignee if not the writer
    if task["assignee_id"] and task["assignee_id"] != current_user["id"]:
        await create_and_send_notification(
            task["assignee_id"],
            f"{current_user['full_name']} commented on task: {task['title']}"
        )
        
    # Send notification to project owner if they are not the writer and not the assignee
    project = database.get_project(task["project_id"])
    if project["owner_id"] != current_user["id"] and project["owner_id"] != task["assignee_id"]:
        await create_and_send_notification(
            project["owner_id"],
            f"{current_user['full_name']} commented on task: {task['title']} in {project['name']}"
        )
        
    # Broadcast comment addition to task viewers in project
    await manager.broadcast_to_project(task["project_id"], {
        "type": "comment_added",
        "project_id": task["project_id"],
        "data": {
            "task_id": task_id,
            "comment": new_comment
        }
    })
    
    return new_comment

@app.get("/api/tasks/{task_id}/comments")
def get_comments(task_id: int, current_user: dict = Depends(auth.get_current_user)):
    task = database.get_task(task_id)
    if not task:
        raise HTTPException(status_code=404, detail="Task not found.")
        
    if not database.is_project_member(task["project_id"], current_user["id"]):
        raise HTTPException(status_code=403, detail="Access denied.")
        
    return database.get_task_comments(task_id)

# --- Notification Routes ---

@app.get("/api/notifications")
def get_notifications(current_user: dict = Depends(auth.get_current_user)):
    return database.get_user_notifications(current_user["id"])

@app.post("/api/notifications/{notification_id}/read")
def read_notification(notification_id: int, current_user: dict = Depends(auth.get_current_user)):
    success = database.mark_notification_as_read(notification_id, current_user["id"])
    return {"status": "success" if success else "failed"}

@app.post("/api/notifications/read-all")
def read_all_notifications(current_user: dict = Depends(auth.get_current_user)):
    database.mark_all_notifications_as_read(current_user["id"])
    return {"status": "success"}

# --- Static File Serving & Root SPA ---

@app.get("/")
def read_root():
    return FileResponse(os.path.join(os.path.dirname(__file__), "static", "index.html"))

# Mount the rest of the static resources at /static
app.mount("/static", StaticFiles(directory=os.path.join(os.path.dirname(__file__), "static")), name="static")
