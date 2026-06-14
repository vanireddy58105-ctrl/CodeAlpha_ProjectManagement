import sqlite3
import os
from datetime import datetime

DB_PATH = os.path.join(os.path.dirname(__file__), "database.db")

def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("PRAGMA foreign_keys = ON;")
    
    # 1. Users Table
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT UNIQUE NOT NULL,
        hashed_password TEXT NOT NULL,
        full_name TEXT NOT NULL,
        avatar_color TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    """)
    
    # 2. Sessions Table
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS sessions (
        token TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL,
        expires_at TIMESTAMP NOT NULL,
        FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    """)
    
    # 3. Projects Table
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS projects (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        description TEXT,
        owner_id INTEGER NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(owner_id) REFERENCES users(id) ON DELETE CASCADE
    );
    """)
    
    # 4. Project Members Table
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS project_members (
        project_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        role TEXT NOT NULL, -- 'owner', 'member'
        PRIMARY KEY(project_id, user_id),
        FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE,
        FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    """)
    
    # 5. Tasks Table
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS tasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        project_id INTEGER NOT NULL,
        title TEXT NOT NULL,
        description TEXT,
        status TEXT NOT NULL DEFAULT 'todo', -- 'todo', 'in_progress', 'review', 'done'
        priority TEXT NOT NULL DEFAULT 'medium', -- 'low', 'medium', 'high'
        due_date TEXT,
        assignee_id INTEGER,
        creator_id INTEGER NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE,
        FOREIGN KEY(assignee_id) REFERENCES users(id) ON DELETE SET NULL,
        FOREIGN KEY(creator_id) REFERENCES users(id) ON DELETE CASCADE
    );
    """)
    
    # 6. Comments Table
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS comments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        task_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        content TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(task_id) REFERENCES tasks(id) ON DELETE CASCADE,
        FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    """)
    
    # 7. Notifications Table
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS notifications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        content TEXT NOT NULL,
        read INTEGER DEFAULT 0, -- 0 = Unread, 1 = Read
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    """)
    
    conn.commit()
    conn.close()

# --- User Helpers ---

def create_user(email, hashed_password, full_name, avatar_color):
    conn = get_db()
    cursor = conn.cursor()
    try:
        cursor.execute(
            "INSERT INTO users (email, hashed_password, full_name, avatar_color) VALUES (?, ?, ?, ?)",
            (email.lower().strip(), hashed_password, full_name.strip(), avatar_color)
        )
        conn.commit()
        return cursor.lastrowid
    except sqlite3.IntegrityError:
        return None
    finally:
        conn.close()

def get_user_by_email(email):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM users WHERE email = ?", (email.lower().strip(),))
    row = cursor.fetchone()
    conn.close()
    return dict(row) if row else None

def get_user_by_id(user_id):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("SELECT id, email, full_name, avatar_color, created_at FROM users WHERE id = ?", (user_id,))
    row = cursor.fetchone()
    conn.close()
    return dict(row) if row else None

def search_users_by_email(query):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute(
        "SELECT id, email, full_name, avatar_color FROM users WHERE email LIKE ? LIMIT 10",
        (f"%{query.strip()}%",)
    )
    rows = cursor.fetchall()
    conn.close()
    return [dict(row) for row in rows]

# --- Session Helpers ---

def create_session(token, user_id, expires_at):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute(
        "INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)",
        (token, user_id, expires_at.isoformat())
    )
    conn.commit()
    conn.close()

def get_user_by_session_token(token):
    conn = get_db()
    cursor = conn.cursor()
    # Find user if token is valid and not expired
    now = datetime.utcnow().isoformat()
    cursor.execute("""
        SELECT u.id, u.email, u.full_name, u.avatar_color
        FROM sessions s
        JOIN users u ON s.user_id = u.id
        WHERE s.token = ? AND s.expires_at > ?
    """, (token, now))
    row = cursor.fetchone()
    conn.close()
    return dict(row) if row else None

def delete_session(token):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("DELETE FROM sessions WHERE token = ?", (token,))
    conn.commit()
    conn.close()

# --- Project Helpers ---

def create_project(name, description, owner_id):
    conn = get_db()
    cursor = conn.cursor()
    try:
        # Create Project
        cursor.execute(
            "INSERT INTO projects (name, description, owner_id) VALUES (?, ?, ?)",
            (name.strip(), description.strip() if description else "", owner_id)
        )
        project_id = cursor.lastrowid
        
        # Add Creator as Owner in project_members
        cursor.execute(
            "INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, ?)",
            (project_id, owner_id, "owner")
        )
        conn.commit()
        return project_id
    except Exception:
        return None
    finally:
        conn.close()

def get_project(project_id):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM projects WHERE id = ?", (project_id,))
    row = cursor.fetchone()
    conn.close()
    return dict(row) if row else None

def get_user_projects(user_id):
    conn = get_db()
    cursor = conn.cursor()
    # Select projects where user is a member
    cursor.execute("""
        SELECT p.id, p.name, p.description, p.owner_id, p.created_at, pm.role
        FROM projects p
        JOIN project_members pm ON p.id = pm.project_id
        WHERE pm.user_id = ?
        ORDER BY p.created_at DESC
    """, (user_id,))
    rows = cursor.fetchall()
    conn.close()
    return [dict(row) for row in rows]

def add_project_member(project_id, user_id, role="member"):
    conn = get_db()
    cursor = conn.cursor()
    try:
        cursor.execute(
            "INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, ?)",
            (project_id, user_id, role)
        )
        conn.commit()
        return True
    except sqlite3.IntegrityError:
        return False # Already a member
    finally:
        conn.close()

def remove_project_member(project_id, user_id):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute(
        "DELETE FROM project_members WHERE project_id = ? AND user_id = ?",
        (project_id, user_id)
    )
    conn.commit()
    conn.close()

def get_project_members(project_id):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("""
        SELECT u.id, u.email, u.full_name, u.avatar_color, pm.role
        FROM project_members pm
        JOIN users u ON pm.user_id = u.id
        WHERE pm.project_id = ?
    """, (project_id,))
    rows = cursor.fetchall()
    conn.close()
    return [dict(row) for row in rows]

def is_project_member(project_id, user_id):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute(
        "SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?",
        (project_id, user_id)
    )
    row = cursor.fetchone()
    conn.close()
    return row is not None

# --- Task Helpers ---

def create_task(project_id, title, description, status, priority, due_date, assignee_id, creator_id):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute(
        """INSERT INTO tasks 
        (project_id, title, description, status, priority, due_date, assignee_id, creator_id) 
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
        (project_id, title.strip(), description.strip() if description else "", 
         status, priority, due_date, assignee_id, creator_id)
    )
    task_id = cursor.lastrowid
    conn.commit()
    conn.close()
    return task_id

def get_task(task_id):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("""
        SELECT t.*, u.full_name AS assignee_name, u.email AS assignee_email, u.avatar_color AS assignee_avatar_color
        FROM tasks t
        LEFT JOIN users u ON t.assignee_id = u.id
        WHERE t.id = ?
    """, (task_id,))
    row = cursor.fetchone()
    conn.close()
    return dict(row) if row else None

def get_project_tasks(project_id):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("""
        SELECT t.*, u.full_name AS assignee_name, u.avatar_color AS assignee_avatar_color
        FROM tasks t
        LEFT JOIN users u ON t.assignee_id = u.id
        WHERE t.project_id = ?
        ORDER BY t.created_at ASC
    """, (project_id,))
    rows = cursor.fetchall()
    conn.close()
    return [dict(row) for row in rows]

def update_task(task_id, title, description, status, priority, due_date, assignee_id):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute(
        """UPDATE tasks 
           SET title = ?, description = ?, status = ?, priority = ?, due_date = ?, assignee_id = ?
           WHERE id = ?""",
        (title.strip(), description.strip() if description else "", status, priority, due_date, assignee_id, task_id)
    )
    changes = cursor.rowcount
    conn.commit()
    conn.close()
    return changes > 0

def update_task_status(task_id, status):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("UPDATE tasks SET status = ? WHERE id = ?", (status, task_id))
    changes = cursor.rowcount
    conn.commit()
    conn.close()
    return changes > 0

def delete_task(task_id):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("DELETE FROM tasks WHERE id = ?", (task_id,))
    changes = cursor.rowcount
    conn.commit()
    conn.close()
    return changes > 0

# --- Comment Helpers ---

def create_comment(task_id, user_id, content):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute(
        "INSERT INTO comments (task_id, user_id, content) VALUES (?, ?, ?)",
        (task_id, user_id, content.strip())
    )
    comment_id = cursor.lastrowid
    conn.commit()
    conn.close()
    return comment_id

def get_task_comments(task_id):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("""
        SELECT c.*, u.full_name, u.email, u.avatar_color
        FROM comments c
        JOIN users u ON c.user_id = u.id
        WHERE c.task_id = ?
        ORDER BY c.created_at ASC
    """, (task_id,))
    rows = cursor.fetchall()
    conn.close()
    return [dict(row) for row in rows]

# --- Notification Helpers ---

def create_notification(user_id, content):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute(
        "INSERT INTO notifications (user_id, content) VALUES (?, ?)",
        (user_id, content.strip())
    )
    notif_id = cursor.lastrowid
    conn.commit()
    conn.close()
    return notif_id

def get_user_notifications(user_id):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute(
        "SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50",
        (user_id,)
    )
    rows = cursor.fetchall()
    conn.close()
    return [dict(row) for row in rows]

def mark_notification_as_read(notification_id, user_id):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute(
        "UPDATE notifications SET read = 1 WHERE id = ? AND user_id = ?",
        (notification_id, user_id)
    )
    changes = cursor.rowcount
    conn.commit()
    conn.close()
    return changes > 0

def mark_all_notifications_as_read(user_id):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute(
        "UPDATE notifications SET read = 1 WHERE user_id = ?",
        (user_id,)
    )
    changes = cursor.rowcount
    conn.commit()
    conn.close()
    return changes > 0
