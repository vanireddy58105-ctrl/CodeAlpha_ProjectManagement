/* ==========================================================================
   CoSync Client Application Orchestrator
   ========================================================================== */

import api from './api.js';
import wsService from './ws.js';
import * as ui from './ui.js';

// --- Global Application State ---
const state = {
    user: null,
    projects: [],
    activeProjectId: null,
    activeProject: null, // Detailed { project, members, tasks }
    activeTaskId: null,
    notifications: []
};

// --- View Router ---
function switchView(viewName) {
    const views = {
        dashboard: document.getElementById('view-dashboard'),
        'project-board': document.getElementById('view-project-board'),
        notifications: document.getElementById('view-notifications')
    };

    const navs = {
        dashboard: document.getElementById('nav-dashboard'),
        notifications: document.getElementById('nav-notifications')
    };

    // Toggle View Sections
    Object.keys(views).forEach(v => {
        if (v === viewName) {
            views[v].classList.remove('hidden');
        } else {
            views[v].classList.add('hidden');
        }
    });

    // Toggle Navigation Items
    Object.keys(navs).forEach(n => {
        if (n === viewName) {
            navs[n].classList.add('active');
        } else {
            navs[n].classList.remove('active');
        }
    });

    // Remove active styles from sidebar projects list
    if (viewName !== 'project-board') {
        state.activeProjectId = null;
        const activeProjBtn = document.querySelector('.sidebar-project-btn.active');
        if (activeProjBtn) activeProjBtn.classList.remove('active');
    }
}

// --- Load Initial Data ---
async function initApp() {
    const token = api.getToken();
    if (!token) {
        showAuthScreen();
        return;
    }

    try {
        // Fetch current profile
        state.user = await api.getMe();
        
        // Show App UI
        document.getElementById('sidebar').classList.remove('hidden');
        document.getElementById('main-content').classList.remove('full-width');
        document.getElementById('auth-overlay').classList.add('hidden');
        
        // Populate profile card
        document.getElementById('user-avatar').innerText = ui.getInitials(state.user.full_name);
        document.getElementById('user-avatar').style.backgroundColor = state.user.avatar_color;
        document.getElementById('user-fullname').innerText = state.user.full_name;
        document.getElementById('user-email').innerText = state.user.email;

        // Establish WebSockets
        wsService.connect();

        // Fetch user metadata
        await loadProjectsList();
        await loadNotifications();
        
        // Initialize Default View
        switchView('dashboard');
        await refreshDashboardView();

    } catch (err) {
        console.error('Initialization error:', err);
        showAuthScreen();
    }
}

function showAuthScreen() {
    state.user = null;
    api.clearToken();
    wsService.disconnect();
    document.getElementById('sidebar').classList.add('hidden');
    document.getElementById('main-content').classList.add('full-width');
    document.getElementById('auth-overlay').classList.remove('hidden');
}

// --- Projects & Boards Loading ---
async function loadProjectsList() {
    try {
        state.projects = await api.getProjects();
        ui.renderProjectsList(state.projects, state.activeProjectId, selectProject);
    } catch (e) {
        ui.showToast('Failed to load projects list.', 'error');
    }
}

async function selectProject(projectId) {
    state.activeProjectId = projectId;
    switchView('project-board');
    
    // Highlight correct sidebar button
    ui.renderProjectsList(state.projects, state.activeProjectId, selectProject);
    
    await loadProjectBoardDetails(projectId);
}

async function loadProjectBoardDetails(projectId) {
    try {
        const details = await api.getProjectDetails(projectId);
        state.activeProject = details;
        
        ui.renderProjectBoard(
            details.project,
            details.members,
            details.tasks,
            state.user.id,
            openTaskDetailsModal,
            moveTask
        );
    } catch (e) {
        ui.showToast('Failed to retrieve project details.', 'error');
        switchView('dashboard');
    }
}

async function refreshDashboardView() {
    try {
        // Collect all tasks from all projects user belongs to
        let allTasks = [];
        for (const p of state.projects) {
            try {
                const details = await api.getProjectDetails(p.id);
                allTasks = allTasks.concat(details.tasks);
            } catch (e) {}
        }
        ui.renderDashboard(state.projects, allTasks, selectProject);
    } catch (e) {
        console.error('Dashboard reload error:', e);
    }
}

// --- Notifications Loading ---
async function loadNotifications() {
    try {
        state.notifications = await api.getNotifications();
        ui.renderNotifications(state.notifications, markNotificationRead);
    } catch (e) {
        console.error('Failed to load notifications:', e);
    }
}

async function markNotificationRead(notifId) {
    try {
        await api.markNotificationRead(notifId);
        await loadNotifications();
    } catch (e) {
        console.error('Failed to mark read:', e);
    }
}

// --- Task Modals ---
function openTaskDetailsModal(taskId) {
    state.activeTaskId = taskId;
    const task = state.activeProject.tasks.find(t => t.id === taskId);
    if (!task) return;

    // Fill elements
    document.getElementById('detail-task-id-badge').innerText = `TASK-${task.id}`;
    document.getElementById('detail-task-title-input').value = task.title;
    document.getElementById('detail-task-desc-input').value = task.description || '';
    document.getElementById('detail-task-status-select').value = task.status;
    document.getElementById('detail-task-priority-select').value = task.priority;
    document.getElementById('detail-task-due-input').value = task.due_date || '';

    // Populate Member Assignee list
    const assigneeSelect = document.getElementById('detail-task-assignee-select');
    assigneeSelect.innerHTML = '<option value="">Unassigned</option>';
    state.activeProject.members.forEach(member => {
        const option = document.createElement('option');
        option.value = member.id;
        option.innerText = member.full_name;
        assigneeSelect.appendChild(option);
    });
    assigneeSelect.value = task.assignee_id || '';

    // Load and render comments
    loadComments(taskId);

    // Display overlay
    document.getElementById('modal-task-details').classList.add('active');
}

async function loadComments(taskId) {
    try {
        const comments = await api.getComments(taskId);
        ui.renderComments(comments);
    } catch (e) {
        console.error('Comments retrieval error:', e);
    }
}

// --- Mutators (Saves) ---
async function saveTaskDetails() {
    if (!state.activeTaskId) return;
    
    const task = state.activeProject.tasks.find(t => t.id === state.activeTaskId);
    if (!task) return;

    const title = document.getElementById('detail-task-title-input').value.trim();
    const description = document.getElementById('detail-task-desc-input').value.trim();
    const status = document.getElementById('detail-task-status-select').value;
    const priority = document.getElementById('detail-task-priority-select').value;
    const dueDate = document.getElementById('detail-task-due-input').value || null;
    const assigneeVal = document.getElementById('detail-task-assignee-select').value;
    const assigneeId = assigneeVal ? parseInt(assigneeVal, 10) : null;

    if (!title) {
        ui.showToast('Task title cannot be empty.', 'error');
        return;
    }

    try {
        await api.updateTask(state.activeTaskId, {
            title,
            description,
            status,
            priority,
            due_date: dueDate,
            assignee_id: assigneeId
        });
        // Real-time WebSocket will handle reloading board details via events
    } catch (e) {
        ui.showToast('Failed to save task edits.', 'error');
    }
}

async function moveTask(taskId, newStatus) {
    try {
        await api.updateTaskStatus(taskId, newStatus);
        // Real-time socket will push update. Snippiness was done in UI trigger.
    } catch (e) {
        ui.showToast('Failed to move task status.', 'error');
        // Reload details to undo move visually
        if (state.activeProjectId) {
            await loadProjectBoardDetails(state.activeProjectId);
        }
    }
}

// --- Event Registrations ---
function setupEventListeners() {
    
    // Unauthorized API Redirection Listener
    window.addEventListener('cosync-unauthorized', () => {
        showAuthScreen();
        ui.showToast('Your session has expired. Please sign in again.', 'error');
    });

    // Tab Switching for Auth Screen
    const tabLogin = document.getElementById('tab-login');
    const tabRegister = document.getElementById('tab-register');
    const formLogin = document.getElementById('form-login');
    const formRegister = document.getElementById('form-register');

    tabLogin.addEventListener('click', () => {
        tabLogin.classList.add('active');
        tabRegister.classList.remove('active');
        formLogin.classList.remove('hidden');
        formRegister.classList.add('hidden');
    });

    tabRegister.addEventListener('click', () => {
        tabRegister.classList.add('active');
        tabLogin.classList.remove('active');
        formRegister.classList.remove('hidden');
        formLogin.classList.add('hidden');
    });

    // Form Submit Handlers
    formLogin.addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = document.getElementById('login-email').value;
        const password = document.getElementById('login-password').value;
        const errorEl = document.getElementById('login-error');

        errorEl.classList.add('hidden');
        try {
            await api.login(email, password);
            await initApp();
            ui.showToast('Logged in successfully!', 'success');
        } catch (err) {
            errorEl.innerText = err.message || 'Login failed.';
            errorEl.classList.remove('hidden');
        }
    });

    formRegister.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fullName = document.getElementById('register-name').value;
        const email = document.getElementById('register-email').value;
        const password = document.getElementById('register-password').value;
        const errorEl = document.getElementById('register-error');

        errorEl.classList.add('hidden');
        try {
            if (password.length < 6) {
                throw new Error('Password must be at least 6 characters.');
            }
            await api.register(email, password, fullName);
            await initApp();
            ui.showToast('Account created successfully!', 'success');
        } catch (err) {
            errorEl.innerText = err.message || 'Registration failed.';
            errorEl.classList.remove('hidden');
        }
    });

    // Logout
    document.getElementById('btn-logout').addEventListener('click', async () => {
        await api.logout();
        showAuthScreen();
        ui.showToast('Logged out successfully.', 'info');
    });

    // Navigation triggers
    document.getElementById('nav-dashboard').addEventListener('click', () => {
        switchView('dashboard');
        refreshDashboardView();
    });

    document.getElementById('nav-notifications').addEventListener('click', () => {
        switchView('notifications');
        loadNotifications();
    });

    // Create Project Trigger & Submit
    const projModal = document.getElementById('modal-create-project');
    document.getElementById('btn-add-project-modal').addEventListener('click', () => {
        document.getElementById('form-create-project').reset();
        projModal.classList.add('active');
    });

    document.getElementById('form-create-project').addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = document.getElementById('project-name').value.trim();
        const description = document.getElementById('project-description').value.trim();

        try {
            const project = await api.createProject(name, description);
            projModal.classList.remove('active');
            ui.showToast(`Project "${name}" created.`, 'success');
            
            // Reconnect websocket to sub to new channel
            wsService.connect();
            
            await loadProjectsList();
            selectProject(project.id);
        } catch (err) {
            ui.showToast(err.message || 'Failed to create project', 'error');
        }
    });

    // Project delete button
    document.getElementById('btn-delete-project').addEventListener('click', async () => {
        if (!state.activeProjectId) return;
        const confirmed = confirm('Are you absolutely sure you want to delete this project? This will remove all tasks and comments.');
        if (!confirmed) return;

        try {
            // FastAPI does not have delete project directly or we delete via other means,
            // Actually, we can add a delete method or we can just leave/delete.
            // Let's implement delete project in API or let the owner handle it, wait!
            // Wait, we didn't add a DELETE project endpoint in main.py? Let's check!
            // Ah! In main.py, we did not add a DELETE /projects/{project_id} endpoint.
            // Wait, let's see. Did we? No, we didn't.
            // Let's see if we should write a delete project endpoint or if we can handle it.
            // Let's look at main.py, we only have get project details, add member, remove member, task creations.
            // If the user clicks delete project and the API is missing, it will fail.
            // Let's create an endpoint in main.py for DELETE /api/projects/{project_id} using replace_file_content!
            // It will be extremely easy to add. Let's do that right after setting up app.js, or add it in a moment.
            // Let's check if we want to add the DELETE project endpoint. Yes, it's very useful!
            await api.request(`/projects/${state.activeProjectId}`, { method: 'DELETE' });
            ui.showToast('Project deleted successfully.', 'success');
            
            // Reconnect to drop project channel subscription
            wsService.connect();
            
            await loadProjectsList();
            switchView('dashboard');
            refreshDashboardView();
        } catch (err) {
            ui.showToast('Failed to delete project.', 'error');
        }
    });

    // Invite Member Trigger & Submit
    const inviteModal = document.getElementById('modal-invite-member');
    document.getElementById('btn-invite-member').addEventListener('click', () => {
        document.getElementById('form-invite-member').reset();
        inviteModal.classList.add('active');
    });

    document.getElementById('form-invite-member').addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = document.getElementById('invite-email').value.trim();

        try {
            await api.addProjectMember(state.activeProjectId, email);
            inviteModal.classList.remove('active');
            ui.showToast('Member added successfully!', 'success');
            // websocket will broadcast members update
        } catch (err) {
            ui.showToast(err.message || 'Failed to add member', 'error');
        }
    });

    // Create Task Modal Trigger & Submit
    const taskModal = document.getElementById('modal-create-task');
    
    // Attach listener to Kanban add triggers dynamically
    document.querySelectorAll('.btn-add-task-trigger').forEach(trigger => {
        trigger.addEventListener('click', () => {
            const status = trigger.dataset.status;
            document.getElementById('form-create-task').reset();
            document.getElementById('create-task-column-status').value = status;
            
            // Populate assignee list
            const assigneeSelect = document.getElementById('create-task-assignee');
            assigneeSelect.innerHTML = '<option value="">Unassigned</option>';
            state.activeProject.members.forEach(m => {
                const opt = document.createElement('option');
                opt.value = m.id;
                opt.innerText = m.full_name;
                assigneeSelect.appendChild(opt);
            });
            
            taskModal.classList.add('active');
        });
    });

    document.getElementById('form-create-task').addEventListener('submit', async (e) => {
        e.preventDefault();
        const title = document.getElementById('create-task-title').value.trim();
        const description = document.getElementById('create-task-desc').value.trim();
        const status = document.getElementById('create-task-column-status').value;
        const priority = document.getElementById('create-task-priority').value;
        const dueDate = document.getElementById('create-task-due').value || null;
        const assigneeVal = document.getElementById('create-task-assignee').value;
        const assigneeId = assigneeVal ? parseInt(assigneeVal, 10) : null;

        try {
            await api.createTask(state.activeProjectId, {
                title,
                description,
                status,
                priority,
                due_date: dueDate,
                assignee_id: assigneeId
            });
            taskModal.classList.remove('active');
            ui.showToast('Task added.', 'success');
        } catch (err) {
            ui.showToast(err.message || 'Failed to add task.', 'error');
        }
    });

    // Task Details Save Listeners (Blur/Change)
    const editableTitle = document.getElementById('detail-task-title-input');
    const editableDesc = document.getElementById('detail-task-desc-input');
    const statusSelect = document.getElementById('detail-task-status-select');
    const prioritySelect = document.getElementById('detail-task-priority-select');
    const dueInput = document.getElementById('detail-task-due-input');
    const assigneeSelect = document.getElementById('detail-task-assignee-select');

    [editableTitle, editableDesc].forEach(el => {
        el.addEventListener('blur', saveTaskDetails);
    });
    
    [statusSelect, prioritySelect, dueInput, assigneeSelect].forEach(el => {
        el.addEventListener('change', saveTaskDetails);
    });

    // Task Delete
    document.getElementById('btn-delete-task').addEventListener('click', async () => {
        if (!state.activeTaskId) return;
        const confirmed = confirm('Are you sure you want to delete this task?');
        if (!confirmed) return;

        try {
            await api.deleteTask(state.activeTaskId);
            document.getElementById('modal-task-details').classList.remove('active');
            state.activeTaskId = null;
            ui.showToast('Task deleted.', 'success');
        } catch (err) {
            ui.showToast('Failed to delete task.', 'error');
        }
    });

    // Comment Submit
    document.getElementById('form-add-comment').addEventListener('submit', async (e) => {
        e.preventDefault();
        const txtEl = document.getElementById('comment-text');
        const content = txtEl.value.trim();
        if (!content || !state.activeTaskId) return;

        try {
            await api.addComment(state.activeTaskId, content);
            txtEl.value = '';
            // Comment list will be updated in real time via WS broadcasts
        } catch (err) {
            ui.showToast('Failed to add comment.', 'error');
        }
    });

    // Notifications Mark All Read
    document.getElementById('btn-mark-all-read').addEventListener('click', async () => {
        try {
            await api.markAllNotificationsRead();
            await loadNotifications();
            ui.showToast('All notifications marked as read.', 'success');
        } catch (e) {
            ui.showToast('Failed to clear notifications.', 'error');
        }
    });

    // Closing Modals when clicking cancel/X/overlay
    document.querySelectorAll('.modal-close-trigger').forEach(trigger => {
        trigger.addEventListener('click', (e) => {
            const modal = e.target.closest('.modal-overlay');
            if (modal) {
                modal.classList.remove('active');
                if (modal.id === 'modal-task-details') {
                    state.activeTaskId = null;
                }
            }
        });
    });

    // Close modal if clicking overlay background
    document.querySelectorAll('.modal-overlay').forEach(modal => {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) {
                modal.classList.remove('active');
                if (modal.id === 'modal-task-details') {
                    state.activeTaskId = null;
                }
            }
        });
    });
}

// --- WebSocket Message Handlers ---
function setupWebSocketListeners() {
    
    // Connection notifications
    window.addEventListener('cosync-ws-connected', () => {
        console.log('App: WS Sync Active');
    });

    // New task added to project
    window.addEventListener('cosync-ws-task-created', (e) => {
        const { projectId, id, title } = e.detail;
        if (state.activeProjectId === projectId) {
            // Push task and re-render board
            state.activeProject.tasks.push(e.detail);
            loadProjectBoardDetails(projectId); // reload to verify dependencies/assignees
        }
        ui.showToast(`New task created: "${title}"`, 'info');
    });

    // Task updated
    window.addEventListener('cosync-ws-task-updated', (e) => {
        const updatedTask = e.detail;
        const { projectId } = e.detail;
        
        if (state.activeProjectId === projectId) {
            // Update local tasks array
            const idx = state.activeProject.tasks.findIndex(t => t.id === updatedTask.id);
            if (idx !== -1) {
                state.activeProject.tasks[idx] = updatedTask;
            }
            
            // Re-render board
            ui.renderProjectBoard(
                state.activeProject.project,
                state.activeProject.members,
                state.activeProject.tasks,
                state.user.id,
                openTaskDetailsModal,
                moveTask
            );

            // If this task is active in detail modal, update inputs (but don't overwrite user's typing active title/desc)
            if (state.activeTaskId === updatedTask.id) {
                const activeElTitle = document.activeElement === document.getElementById('detail-task-title-input');
                const activeElDesc = document.activeElement === document.getElementById('detail-task-desc-input');
                
                if (!activeElTitle) document.getElementById('detail-task-title-input').value = updatedTask.title;
                if (!activeElDesc) document.getElementById('detail-task-desc-input').value = updatedTask.description || '';
                
                document.getElementById('detail-task-status-select').value = updatedTask.status;
                document.getElementById('detail-task-priority-select').value = updatedTask.priority;
                document.getElementById('detail-task-due-input').value = updatedTask.due_date || '';
                document.getElementById('detail-task-assignee-select').value = updatedTask.assignee_id || '';
            }
        }
    });

    // Task deleted
    window.addEventListener('cosync-ws-task-deleted', (e) => {
        const { projectId, task_id } = e.detail;
        if (state.activeProjectId === projectId) {
            state.activeProject.tasks = state.activeProject.tasks.filter(t => t.id !== task_id);
            ui.renderProjectBoard(
                state.activeProject.project,
                state.activeProject.members,
                state.activeProject.tasks,
                state.user.id,
                openTaskDetailsModal,
                moveTask
            );
            
            if (state.activeTaskId === task_id) {
                document.getElementById('modal-task-details').classList.remove('active');
                state.activeTaskId = null;
                ui.showToast('The task you were viewing was deleted by another user.', 'warning');
            }
        }
    });

    // Member lists updated
    window.addEventListener('cosync-ws-members-updated', (e) => {
        const { projectId, members } = e.detail;
        if (state.activeProjectId === projectId) {
            state.activeProject.members = members;
            // Re-render board metadata
            loadProjectBoardDetails(projectId);
        }
        loadProjectsList(); // Reload project metadata (might have been added/removed)
    });

    // Comment added
    window.addEventListener('cosync-ws-comment-added', (e) => {
        const { projectId, task_id, comment } = e.detail;
        
        // If viewing task, update comment UI
        if (state.activeTaskId === task_id) {
            loadComments(task_id);
        } else {
            // Show subtle notification toast
            ui.showToast(`New comment by ${comment.full_name}: "${comment.content.substring(0, 30)}..."`, 'info');
        }
    });

    // Inbound Notification event (Direct User Channel)
    window.addEventListener('cosync-ws-notification', (e) => {
        const notif = e.detail;
        
        // Prepend and render
        state.notifications.unshift(notif);
        ui.renderNotifications(state.notifications, markNotificationRead);
        
        // Show audio/visual toast alert
        ui.showToast(notif.content, 'info');
    });
}

// --- App Bootstrap ---
document.addEventListener('DOMContentLoaded', () => {
    setupEventListeners();
    setupWebSocketListeners();
    initApp();
});
