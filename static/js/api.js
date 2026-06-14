/* ==========================================================================
   CoSync API Client Service Layer
   ========================================================================== */

const API_BASE = '/api';

class ApiService {
    constructor() {
        this.tokenKey = 'cosync_session_token';
    }

    setToken(token) {
        localStorage.setItem(this.tokenKey, token);
    }

    getToken() {
        return localStorage.getItem(this.tokenKey);
    }

    clearToken() {
        localStorage.removeItem(this.tokenKey);
    }

    async request(path, options = {}) {
        const url = `${API_BASE}${path}`;
        const headers = {
            'Content-Type': 'application/json',
            ...(options.headers || {})
        };

        const token = this.getToken();
        if (token) {
            headers['Authorization'] = `Bearer ${token}`;
        }

        const fetchOptions = {
            ...options,
            headers
        };

        try {
            const response = await fetch(url, fetchOptions);
            
            // Handle HTTP error responses
            if (!response.ok) {
                if (response.status === 401) {
                    this.clearToken();
                    // Dispatch a custom event to notify app-level router to redirect to auth
                    window.dispatchEvent(new CustomEvent('cosync-unauthorized'));
                }
                const errData = await response.json().catch(() => ({}));
                throw new Error(errData.detail || `Request failed with status ${response.status}`);
            }

            // Return JSON if present, otherwise text
            const contentType = response.headers.get('content-type');
            if (contentType && contentType.includes('application/json')) {
                return await response.json();
            }
            return await response.text();
        } catch (error) {
            console.error(`API Error on ${path}:`, error);
            throw error;
        }
    }

    // --- Authentication ---
    async login(email, password) {
        const data = await this.request('/auth/login', {
            method: 'POST',
            body: JSON.stringify({ email, password })
        });
        if (data.token) {
            this.setToken(data.token);
        }
        return data;
    }

    async register(email, password, fullName) {
        const data = await this.request('/auth/register', {
            method: 'POST',
            body: JSON.stringify({ email, password, full_name: fullName })
        });
        if (data.token) {
            this.setToken(data.token);
        }
        return data;
    }

    async getMe() {
        return await this.request('/auth/me');
    }

    async logout() {
        try {
            await this.request('/auth/logout', { method: 'POST' });
        } catch (e) {
            // Ignore logout API failures and clear token locally anyway
        } finally {
            this.clearToken();
        }
    }

    // --- Projects ---
    async getProjects() {
        return await this.request('/projects');
    }

    async createProject(name, description) {
        return await this.request('/projects', {
            method: 'POST',
            body: JSON.stringify({ name, description })
        });
    }

    async getProjectDetails(projectId) {
        return await this.request(`/projects/${projectId}`);
    }

    async addProjectMember(projectId, email) {
        return await this.request(`/projects/${projectId}/members`, {
            method: 'POST',
            body: JSON.stringify({ email })
        });
    }

    async removeProjectMember(projectId, userId) {
        return await this.request(`/projects/${projectId}/members/${userId}`, {
            method: 'DELETE'
        });
    }

    // --- Tasks ---
    async createTask(projectId, taskData) {
        return await this.request(`/projects/${projectId}/tasks`, {
            method: 'POST',
            body: JSON.stringify(taskData)
        });
    }

    async updateTask(taskId, taskData) {
        return await this.request(`/tasks/${taskId}`, {
            method: 'PUT',
            body: JSON.stringify(taskData)
        });
    }

    async updateTaskStatus(taskId, status) {
        return await this.request(`/tasks/${taskId}/status`, {
            method: 'PUT',
            body: JSON.stringify({ status })
        });
    }

    async deleteTask(taskId) {
        return await this.request(`/tasks/${taskId}`, {
            method: 'DELETE'
        });
    }

    // --- Comments ---
    async getComments(taskId) {
        return await this.request(`/tasks/${taskId}/comments`);
    }

    async addComment(taskId, content) {
        return await this.request(`/tasks/${taskId}/comments`, {
            method: 'POST',
            body: JSON.stringify({ content })
        });
    }

    // --- Notifications ---
    async getNotifications() {
        return await this.request('/notifications');
    }

    async markNotificationRead(notificationId) {
        return await this.request(`/notifications/${notificationId}/read`, {
            method: 'POST'
        });
    }

    async markAllNotificationsRead() {
        return await this.request('/notifications/read-all', {
            method: 'POST'
        });
    }
}

export const api = new ApiService();
export default api;
