# CoSync — Collaborative Kanban Board (Trello/Asana Clone)

CoSync is a full-stack, real-time project management and collaboration board. It features a responsive HSL-based dark mode design, user auth session controls, multiple group workspaces, native drag-and-drop tasks, comment threads, and a WebSocket notification system.

## ✨ Features

- **Authentication System**: Secure signup/signin using PBKDF2/SHA-256 password hashing and session tokens.
- **Collaborative Project Workspaces**: Create project workspaces and invite other registered members by email.
- **Real-Time Kanban Board**: Drag-and-drop tasks between "To Do", "In Progress", "In Review", and "Done" columns. Boards sync instantly across all logged-in users.
- **Task Attributes**: Manage priority levels, due dates, assignee members, and description logs.
- **Comments & Activity Feed**: Communication thread inside task details syncing in real-time.
- **Real-Time Alerts**: Receive immediate notifications when assigned a task, added to a project, or when a teammate leaves comments.

---

## 🛠️ Local Setup and Launch

Ensure you have **Python 3.10+** installed, then run the launcher script from the workspace directory:

```bash
python run.py
```

This script will automatically:
1. Initialize a Python virtual environment (`venv/`).
2. Install dependencies (`fastapi`, `uvicorn`, `websockets`).
3. Setup and seed the local `database.db` SQLite file.
4. Launch the web server locally at **`http://127.0.0.1:8000`**.

---

## 🐙 Push to GitHub Repository

To host the codebase on GitHub and show it in your portfolio:

1. Create a new repository on your GitHub account (leave it empty without initializing README or gitignore).
2. Open your terminal inside the project directory and run:
   ```bash
   git init
   # Create a .gitignore to exclude virtual environments and database states
   echo "venv/" >> .gitignore
   echo "__pycache__/" >> .gitignore
   echo "*.pyc" >> .gitignore
   echo "database.db" >> .gitignore
   
   git add .
   git commit -m "Initial commit of CoSync project board"
   git branch -M main
   git remote add origin <your-github-repo-url>
   git push -u origin main
   ```

---

## ☁️ Deploy & Generate a Permanent Website Link

You can deploy the application for free to get a live, permanent sharing link using **Render** or **Railway**.

### Option A: Deploying on Render (Free Tier)
1. Register/Login on **[Render.com](https://render.com)**.
2. Click the **New +** button at the top-right and select **Web Service**.
3. Connect your GitHub account and select your `cosync` repository.
4. Set the configuration details:
   - **Name**: `cosync-board` (or any custom name)
   - **Environment / Runtime**: Select **Docker** (Render will automatically detect the root `Dockerfile` and build it).
   - **Instance Type**: Select **Free**.
5. Click **Deploy Web Service**.
6. Once the build is successful, Render will provide a permanent link at the top (e.g., `https://cosync-board.onrender.com`).

### Option B: Deploying on Railway
1. Sign up on **[Railway.app](https://railway.app)**.
2. Click **New Project** > **Deploy from GitHub repo**.
3. Select your repository.
4. Click **Deploy Now**. Railway will automatically build using the `Dockerfile`.
5. Once deployed, go to the service **Settings** > **Domains** > Click **Generate Domain** to get a permanent link (e.g., `https://cosync-board-production.up.railway.app`).

### Post link to GitHub
After deploying, go to your GitHub repository:
1. Click the **cogwheel** icon (Settings) next to the **About** section on the right sidebar.
2. Paste your permanent website link into the **Website** field.
3. Save changes. This will make your live demo link visible to recruiters and visitors at the top of your repository page!
