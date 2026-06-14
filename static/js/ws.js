/* ==========================================================================
   CoSync Real-Time WebSocket Service
   ========================================================================== */

import api from './api.js';

class WebSocketService {
    constructor() {
        this.socket = null;
        this.reconnectAttempts = 0;
        this.maxReconnectAttempts = 5;
        this.reconnectTimeout = 2000; // start at 2s
        this.pingInterval = null;
    }

    connect() {
        const token = api.getToken();
        if (!token) {
            console.warn('WS: Cannot connect, no session token found.');
            return;
        }

        // Close existing if open
        this.disconnect();

        // Build WebSocket URL
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const host = window.location.host;
        const wsUrl = `${protocol}//${host}/ws?token=${encodeURIComponent(token)}`;

        console.log(`WS: Connecting to ${protocol}//${host}/ws...`);
        this.socket = new WebSocket(wsUrl);

        this.socket.onopen = () => {
            console.log('WS: Connection established successfully.');
            this.reconnectAttempts = 0;
            this.reconnectTimeout = 2000;
            
            // Setup Ping/Pong to keep connection alive on some firewalls/proxies
            this.startPing();
            
            window.dispatchEvent(new CustomEvent('cosync-ws-connected'));
        };

        this.socket.onmessage = (event) => {
            if (event.data === 'pong') {
                return;
            }

            try {
                const message = JSON.parse(event.data);
                this.handleMessage(message);
            } catch (err) {
                console.error('WS: Failed to parse message JSON:', err, event.data);
            }
        };

        this.socket.onerror = (error) => {
            console.error('WS: Socket error encountered:', error);
        };

        this.socket.onclose = (event) => {
            console.log(`WS: Connection closed. Code: ${event.code}, Reason: ${event.reason}`);
            this.stopPing();
            window.dispatchEvent(new CustomEvent('cosync-ws-disconnected'));
            
            // Reconnect if not intentional (not code 1000 or 1001)
            if (event.code !== 1000 && event.code !== 1008) {
                this.attemptReconnect();
            }
        };
    }

    disconnect() {
        this.stopPing();
        if (this.socket) {
            this.socket.close(1000, 'Normal Closure');
            this.socket = null;
        }
    }

    startPing() {
        this.stopPing();
        this.pingInterval = setInterval(() => {
            if (this.socket && this.socket.readyState === WebSocket.OPEN) {
                this.socket.send('ping');
            }
        }, 30000); // Send ping every 30 seconds
    }

    stopPing() {
        if (this.pingInterval) {
            clearInterval(this.pingInterval);
            this.pingInterval = null;
        }
    }

    attemptReconnect() {
        if (this.reconnectAttempts >= this.maxReconnectAttempts) {
            console.error('WS: Max reconnection attempts reached. Giving up.');
            return;
        }

        this.reconnectAttempts++;
        const backoff = this.reconnectTimeout * Math.pow(1.5, this.reconnectAttempts - 1);
        console.log(`WS: Reconnecting in ${(backoff / 1000).toFixed(1)}s (Attempt ${this.reconnectAttempts}/${this.maxReconnectAttempts})...`);
        
        setTimeout(() => {
            // Check if token still exists (user might have logged out in the meantime)
            if (api.getToken()) {
                this.connect();
            }
        }, backoff);
    }

    handleMessage(message) {
        const { type, project_id, data } = message;
        console.log(`WS: Event [${type}] received for Project [${project_id || 'Global'}]`);

        // Dispatch a custom event to notify components
        const eventName = `cosync-ws-${type.replace(/_/g, '-')}`;
        window.dispatchEvent(new CustomEvent(eventName, {
            detail: {
                projectId: project_id,
                ...data
            }
        }));
    }
}

export const wsService = new WebSocketService();
export default wsService;
