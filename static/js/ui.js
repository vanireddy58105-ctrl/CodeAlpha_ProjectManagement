/* ==========================================================================
   CoSync DOM UI Rendering Engine
   ========================================================================== */

// Relative time calculator
export function timeAgo(timestamp) {
    if (!timestamp) return '';
    try {
        const now = new Date();
        const dateStr = timestamp.includes('T') ? timestamp : timestamp.replace(' ', 'T') + 'Z';
        const past = new Date(dateStr);
        const elapsed = now - past;
        
        const msPerMinute = 60 * 1000;
        const msPerHour = msPerMinute * 60;
        const msPerDay = msPerHour * 24;
        
        if (elapsed < msPerMinute) {
            return 'just now';
        } else if (elapsed < msPerHour) {
            const m = Math.round(elapsed / msPerMinute);
            return `${m}m ago`;
        } else if (elapsed < msPerDay) {
            const h = Math.round(elapsed / msPerHour);
            return `${h}h ago`;
        } else {
            const d = Math.round(elapsed / msPerDay);
            return `${d}d ago`;
        }
    } catch (e) {
        return 'recently';
    }
}

// Get initials from a full name
export function getInitials(name) {
    if (!name) return '?';
    return name
        .split(' ')
        .map(n => n[0])
        .slice(0, 2)
        .join('')
        .toUpperCase();
}

// Display modern toast banners
export function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    
    let icon = 'fa-info-circle';
    if (type === 'success') icon = 'fa-check-circle';
    if (type === 'error') icon = 'fa-exclamation-circle';

    toast.innerHTML = `
        <i class="fa-solid ${icon} toast-icon"></i>
        <div class="toast-content">${message}</div>
        <i class="fa-solid fa-xmark toast-close"></i>
    `;

    container.appendChild(toast);

    // Click to close
    toast.querySelector('.toast-close').addEventListener('click', () => {
        toast.classList.add('removing');
        setTimeout(() => toast.remove(), 300);
    });

    // Auto remove
    setTimeout(() => {
        if (toast.parentNode) {
            toast.classList.add('removing');
            setTimeout(() => toast.remove(), 300);
        }
    }, 4500);
}

// Render the sidebar project listing
export function renderProjectsList(projects, activeProjectId, onSelectProject) {
    const list = document.getElementById('sidebar-projects-list');
    list.innerHTML = '';

    if (projects.length === 0) {
        list.innerHTML = '<div class="sidebar-project-btn text-muted" style="cursor:default; font-size:12px;">No projects yet</div>';
        return;
    }

    projects.forEach(project => {
        const btn = document.createElement('button');
        btn.className = `sidebar-project-btn ${project.id === activeProjectId ? 'active' : ''}`;
        btn.dataset.id = project.id;
        
        btn.innerHTML = `
            <span># ${project.name}</span>
            ${project.role === 'owner' ? '<i class="fa-solid fa-crown" style="font-size: 10px; opacity:0.6;" title="Owner"></i>' : ''}
        `;
        
        btn.addEventListener('click', () => onSelectProject(project.id));
        list.appendChild(btn);
    });
}

// Render Dashboard View
export function renderDashboard(projects, tasks, onSelectProject) {
    // 1. Calculate status counts across all user projects
    let todo = 0, progress = 0, done = 0;
    tasks.forEach(t => {
        if (t.status === 'todo') todo++;
        else if (t.status === 'in_progress') progress++;
        else if (t.status === 'done') done++;
    });

    document.getElementById('stat-todo-tasks').innerText = todo;
    document.getElementById('stat-progress-tasks').innerText = progress;
    document.getElementById('stat-done-tasks').innerText = done;

    // 2. Render active projects inside the dashboard grid
    const grid = document.getElementById('dashboard-projects-grid');
    grid.innerHTML = '';

    if (projects.length === 0) {
        grid.innerHTML = `
            <div class="no-projects-msg">
                <p>You are not in any projects yet.</p>
                <button class="btn btn-primary mt-2" onclick="document.getElementById('modal-create-project').classList.add('active')">
                    Create a Project
                </button>
            </div>
        `;
        return;
    }

    projects.forEach(project => {
        const card = document.createElement('div');
        card.className = 'project-card';
        card.innerHTML = `
            <h3>${project.name}</h3>
            <p>${project.description || 'No description provided.'}</p>
            <div class="project-card-footer">
                <span>Created ${timeAgo(project.created_at)}</span>
                <span class="project-card-role">${project.role}</span>
            </div>
        `;
        card.addEventListener('click', () => onSelectProject(project.id));
        grid.appendChild(card);
    });
}

// Render Project Kanban Board
export function renderProjectBoard(project, members, tasks, currentUserId, onTaskClick, onTaskMove) {
    document.getElementById('board-project-name').innerText = project.name;
    document.getElementById('board-project-desc').innerText = project.description || 'No description provided.';
    
    // Member lists header
    const membersList = document.getElementById('board-members-list');
    membersList.innerHTML = '';
    
    members.forEach(member => {
        const circle = document.createElement('div');
        circle.className = 'avatar-circle';
        circle.style.backgroundColor = member.avatar_color;
        circle.title = `${member.full_name} (${member.email}) - ${member.role}`;
        circle.innerText = getInitials(member.full_name);
        membersList.appendChild(circle);
    });

    // Toggle delete button visibility based on ownership
    const deleteBtn = document.getElementById('btn-delete-project');
    if (project.owner_id === currentUserId) {
        deleteBtn.classList.remove('hidden');
    } else {
        deleteBtn.classList.add('hidden');
    }

    // Clear Task Columns
    const lists = {
        todo: document.getElementById('list-todo'),
        in_progress: document.getElementById('list-in-progress'),
        review: document.getElementById('list-review'),
        done: document.getElementById('list-done')
    };

    Object.values(lists).forEach(list => list.innerHTML = '');

    // Counts mapping
    const counts = { todo: 0, in_progress: 0, review: 0, done: 0 };

    // Fill Tasks
    tasks.forEach(task => {
        counts[task.status]++;
        
        const card = document.createElement('div');
        card.className = 'task-card';
        card.draggable = true;
        card.dataset.id = task.id;
        
        const isOverdue = task.due_date && new Date(task.due_date) < new Date() && task.status !== 'done';
        const formattedDate = task.due_date ? new Date(task.due_date).toLocaleDateString(undefined, {month: 'short', day: 'numeric'}) : '';

        card.innerHTML = `
            <div class="task-priority-indicator task-priority-${task.priority}"></div>
            <h4>${task.title}</h4>
            <p>${task.description || ''}</p>
            <div class="task-card-meta">
                ${task.due_date ? `
                    <div class="task-due-date ${isOverdue ? 'overdue' : ''}">
                        <i class="fa-regular fa-clock"></i>
                        <span>${formattedDate}${isOverdue ? ' (Overdue)' : ''}</span>
                    </div>
                ` : '<div></div>'}
                
                ${task.assignee_id ? `
                    <div class="task-assignee-avatar" style="background-color: ${task.assignee_avatar_color};" title="Assigned to ${task.assignee_name}">
                        ${getInitials(task.assignee_name)}
                    </div>
                ` : `
                    <div class="task-assignee-avatar unassigned" title="Unassigned">
                        <i class="fa-regular fa-user"></i>
                    </div>
                `}
            </div>
        `;

        // Click to open detail
        card.addEventListener('click', (e) => {
            // Prevent triggering card open if clicking nested action (if any)
            onTaskClick(task.id);
        });

        // Drag events
        card.addEventListener('dragstart', (e) => {
            e.dataTransfer.setData('text/plain', task.id);
            card.classList.add('dragging');
        });

        card.addEventListener('dragend', () => {
            card.classList.remove('dragging');
        });

        if (lists[task.status]) {
            lists[task.status].appendChild(card);
        }
    });

    // Update Counts Labels
    document.getElementById('count-todo').innerText = counts.todo;
    document.getElementById('count-progress').innerText = counts.in_progress;
    document.getElementById('count-review').innerText = counts.review;
    document.getElementById('count-done').innerText = counts.done;

    // Attach Drag/Drop Listeners to Task Lists (columns)
    Object.keys(lists).forEach(status => {
        const listContainer = lists[status];
        
        listContainer.addEventListener('dragover', (e) => {
            e.preventDefault();
            listContainer.classList.add('drag-over');
        });

        listContainer.addEventListener('dragleave', () => {
            listContainer.classList.remove('drag-over');
        });

        listContainer.addEventListener('drop', (e) => {
            e.preventDefault();
            listContainer.classList.remove('drag-over');
            
            const taskId = parseInt(e.dataTransfer.getData('text/plain'), 10);
            const cardElement = document.querySelector(`.task-card[data-id="${taskId}"]`);
            
            if (cardElement) {
                // Snappy Local UI Swap
                listContainer.appendChild(cardElement);
                onTaskMove(taskId, status);
            }
        });
    });
}

// Render Comments List
export function renderComments(comments) {
    const container = document.getElementById('comments-container');
    container.innerHTML = '';

    if (comments.length === 0) {
        container.innerHTML = '<div style="text-align:center; padding: 12px; color:var(--text-muted); font-size:12px;">No comments yet.</div>';
        return;
    }

    comments.forEach(comment => {
        const item = document.createElement('div');
        item.className = 'comment-item';
        
        item.innerHTML = `
            <div class="comment-avatar" style="background-color: ${comment.avatar_color};">
                ${getInitials(comment.full_name)}
            </div>
            <div class="comment-content">
                <div class="comment-meta">
                    <span class="comment-author">${comment.full_name}</span>
                    <span class="comment-time">${timeAgo(comment.created_at)}</span>
                </div>
                <div class="comment-text">${comment.content}</div>
            </div>
        `;
        
        container.appendChild(item);
    });

    // Scroll comment feed to bottom
    container.scrollTop = container.scrollHeight;
}

// Render Notifications
export function renderNotifications(notifications, onMarkRead) {
    const list = document.getElementById('notifications-list');
    list.innerHTML = '';

    const badge = document.getElementById('notif-badge');
    const unreadCount = notifications.filter(n => !n.read).length;
    
    if (unreadCount > 0) {
        badge.innerText = unreadCount;
        badge.classList.remove('hidden');
    } else {
        badge.classList.add('hidden');
    }

    if (notifications.length === 0) {
        list.innerHTML = '<div class="no-notif-msg">No notifications found.</div>';
        return;
    }

    notifications.forEach(notif => {
        const item = document.createElement('li');
        item.className = `notif-item ${notif.read ? '' : 'unread'}`;
        
        item.innerHTML = `
            <div class="notif-icon-box">
                <i class="fa-solid fa-bell"></i>
            </div>
            <div class="notif-body">
                <span class="notif-message">${notif.content}</span>
                <span class="notif-date">${timeAgo(notif.created_at)}</span>
            </div>
            ${!notif.read ? `
                <button class="btn-notif-read" title="Mark as read" data-id="${notif.id}">
                    <i class="fa-solid fa-circle"></i>
                </button>
            ` : ''}
        `;

        const markBtn = item.querySelector('.btn-notif-read');
        if (markBtn) {
            markBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                onMarkRead(notif.id);
            });
        }

        list.appendChild(item);
    });
}
