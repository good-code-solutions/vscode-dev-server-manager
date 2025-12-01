import * as vscode from 'vscode';
import { DevServer, ServerDetector } from './serverDetector';

export class DashboardProvider implements vscode.WebviewViewProvider {
    public static readonly viewType = 'devServerManager.dashboard';
    private _view?: vscode.WebviewView;
    private serverDetector: ServerDetector;
    private servers: DevServer[] = [];
    private refreshTimer: NodeJS.Timeout | undefined;
    private lastScanTime: Date | null = null;

    constructor(private readonly _extensionUri: vscode.Uri) {
        this.serverDetector = new ServerDetector();
        this.startAutoRefresh();
    }

    public resolveWebviewView(
        webviewView: vscode.WebviewView,
        context: vscode.WebviewViewResolveContext,
        _token: vscode.CancellationToken,
    ) {
        this._view = webviewView;

        webviewView.webview.options = {
            enableScripts: true,
            localResourceRoots: [this._extensionUri]
        };

        webviewView.webview.html = this._getHtmlForWebview(webviewView.webview);

        // Handle messages from the webview
        webviewView.webview.onDidReceiveMessage(async message => {
            switch (message.type) {
                case 'refresh':
                    await this.detectServers();
                    break;
                case 'openServer':
                    const server = this.servers.find(s => s.pid === message.pid);
                    if (server) {
                        await vscode.env.openExternal(vscode.Uri.parse(server.url));
                    }
                    break;
                case 'stopServer':
                    const serverToStop = this.servers.find(s => s.pid === message.pid);
                    if (serverToStop) {
                        const success = await this.serverDetector.stopServer(serverToStop.pid);
                        if (success) {
                            vscode.window.showInformationMessage(`🛑 Stopped ${serverToStop.name}`);
                            await this.detectServers();
                        } else {
                            vscode.window.showErrorMessage(`❌ Failed to stop ${serverToStop.name}`);
                        }
                    }
                    break;
                case 'openSettings':
                    vscode.commands.executeCommand('workbench.action.openSettings', 'devServerManager');
                    break;
            }
        });

        // Initial load
        this.detectServers();
    }

    private async detectServers(): Promise<void> {
        this.servers = await this.serverDetector.detectServers();
        this.lastScanTime = new Date();
        this._updateWebview();
    }

    private startAutoRefresh(): void {
        const config = vscode.workspace.getConfiguration('devServerManager');
        const interval = config.get('refreshInterval', 5000);

        if (this.refreshTimer) {
            clearInterval(this.refreshTimer);
        }

        this.refreshTimer = setInterval(() => {
            this.detectServers();
        }, interval);
    }

    private _updateWebview() {
        if (this._view) {
            this._view.webview.postMessage({
                type: 'updateServers',
                servers: this.servers,
                lastScanTime: this.lastScanTime?.toLocaleString()
            });
        }
    }

    public _getHtmlForWebview(webview: vscode.Webview) {
        const nonce = this.getNonce();

        return `<!DOCTYPE html>
        <html lang="en">
        <head>
            <meta charset="UTF-8">
            <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <title>Dev Server Manager</title>
            <style>
                body {
                    font-family: var(--vscode-font-family);
                    font-size: var(--vscode-font-size);
                    background: var(--vscode-editor-background);
                    color: var(--vscode-foreground);
                    margin: 0;
                    padding: 16px;
                }

                .header {
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    margin-bottom: 20px;
                    padding: 16px;
                    background: var(--vscode-sideBar-background);
                    border-radius: 8px;
                    border: 1px solid var(--vscode-panel-border);
                }

                .title {
                    font-size: 18px;
                    font-weight: 600;
                    color: var(--vscode-titleBar-activeForeground);
                    display: flex;
                    align-items: center;
                    gap: 8px;
                }

                .stats {
                    display: flex;
                    gap: 16px;
                    font-size: 12px;
                    color: var(--vscode-descriptionForeground);
                }

                .stat-item {
                    display: flex;
                    flex-direction: column;
                    align-items: center;
                    text-align: center;
                }

                .stat-value {
                    font-size: 16px;
                    font-weight: bold;
                    color: var(--vscode-charts-blue);
                    margin-bottom: 2px;
                }

                .controls {
                    display: flex;
                    gap: 8px;
                    margin-bottom: 16px;
                }

                .btn {
                    padding: 8px 16px;
                    background: var(--vscode-button-background);
                    color: var(--vscode-button-foreground);
                    border: none;
                    border-radius: 4px;
                    cursor: pointer;
                    font-size: 13px;
                    display: flex;
                    align-items: center;
                    gap: 6px;
                    transition: background-color 0.2s;
                }

                .btn:hover {
                    background: var(--vscode-button-hoverBackground);
                }

                .btn.secondary {
                    background: var(--vscode-button-secondaryBackground);
                    color: var(--vscode-button-secondaryForeground);
                }

                .btn.secondary:hover {
                    background: var(--vscode-button-secondaryHoverBackground);
                }

                .server-grid {
                    display: grid;
                    gap: 12px;
                    grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
                }

                .server-card {
                    background: var(--vscode-sideBar-background);
                    border: 1px solid var(--vscode-panel-border);
                    border-radius: 8px;
                    padding: 16px;
                    transition: all 0.2s;
                    position: relative;
                    overflow: hidden;
                }

                .server-card:hover {
                    border-color: var(--vscode-focusBorder);
                    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
                }

                .server-header {
                    display: flex;
                    justify-content: space-between;
                    align-items: flex-start;
                    margin-bottom: 12px;
                }

                .server-name {
                    font-weight: 600;
                    font-size: 16px;
                    color: var(--vscode-titleBar-activeForeground);
                    display: flex;
                    align-items: center;
                    gap: 8px;
                }

                .server-type {
                    background: var(--vscode-badge-background);
                    color: var(--vscode-badge-foreground);
                    padding: 2px 8px;
                    border-radius: 12px;
                    font-size: 11px;
                    font-weight: 500;
                }

                .server-url {
                    font-family: var(--vscode-editor-font-family);
                    color: var(--vscode-textLink-foreground);
                    text-decoration: none;
                    font-size: 14px;
                    word-break: break-all;
                    margin-bottom: 12px;
                    display: block;
                }

                .server-url:hover {
                    text-decoration: underline;
                }

                .server-details {
                    display: grid;
                    grid-template-columns: 1fr 1fr;
                    gap: 8px;
                    font-size: 12px;
                    color: var(--vscode-descriptionForeground);
                    margin-bottom: 12px;
                }

                .detail-item {
                    display: flex;
                    justify-content: space-between;
                }

                .server-actions {
                    display: flex;
                    gap: 8px;
                }

                .server-actions .btn {
                    flex: 1;
                    padding: 6px 12px;
                    font-size: 12px;
                    justify-content: center;
                }

                .btn.danger {
                    background: var(--vscode-errorForeground);
                    color: var(--vscode-editor-background);
                }

                .btn.danger:hover {
                    opacity: 0.8;
                }

                .empty-state {
                    text-align: center;
                    padding: 40px 20px;
                    color: var(--vscode-descriptionForeground);
                }

                .empty-state h3 {
                    color: var(--vscode-foreground);
                    margin-bottom: 8px;
                }

                .status-indicator {
                    width: 8px;
                    height: 8px;
                    border-radius: 50%;
                    background: var(--vscode-charts-green);
                    display: inline-block;
                    margin-right: 6px;
                    animation: pulse 2s infinite;
                }

                @keyframes pulse {
                    0%, 100% { opacity: 1; }
                    50% { opacity: 0.6; }
                }

                .last-scan {
                    margin-top: 16px;
                    text-align: center;
                    font-size: 11px;
                    color: var(--vscode-descriptionForeground);
                }
            </style>
        </head>
        <body>
            <div class="header">
                <div class="title">
                    🚀 Dev Server Manager
                </div>
                <div class="stats">
                    <div class="stat-item">
                        <div class="stat-value" id="server-count">0</div>
                        <div>Active Servers</div>
                    </div>
                </div>
            </div>

            <div class="controls">
                <button class="btn" onclick="refreshServers()">
                    🔄 Refresh
                </button>
                <button class="btn secondary" onclick="openSettings()">
                    ⚙️ Settings
                </button>
            </div>

            <div id="server-container">
                <div class="empty-state">
                    <h3>🔍 Scanning for development servers...</h3>
                    <p>Start your development servers and they will appear here automatically!</p>
                </div>
            </div>

            <div class="last-scan" id="last-scan"></div>

            <script nonce="${nonce}">
                const vscode = acquireVsCodeApi();
                let servers = [];

                window.addEventListener('message', event => {
                    const message = event.data;
                    if (message.type === 'updateServers') {
                        servers = message.servers;
                        updateUI();
                        updateLastScan(message.lastScanTime);
                    }
                });

                function updateUI() {
                    const container = document.getElementById('server-container');
                    const serverCount = document.getElementById('server-count');
                    
                    serverCount.textContent = servers.length;

                    if (servers.length === 0) {
                        container.innerHTML = \`
                            <div class="empty-state">
                                <h3>No development servers found</h3>
                                <p>Start a development server and it will appear here automatically!</p>
                                <p style="margin-top: 16px; font-size: 12px;">
                                    💡 Supported: Vite, Next.js, React, Angular, Vue.js, Express, and more
                                </p>
                            </div>
                        \`;
                        return;
                    }

                    const serverCards = servers.map(server => \`
                        <div class="server-card">
                            <div class="server-header">
                                <div class="server-name">
                                    <span class="status-indicator"></span>
                                    \${server.name}
                                </div>
                                <div class="server-type">\${getServerType(server)}</div>
                            </div>
                            <a href="#" class="server-url" onclick="openServer(event, \${server.pid}); return false;">\${server.url}</a>
                            <div class="server-details">
                                <div class="detail-item">
                                    <span>PID:</span>
                                    <span>\${server.pid}</span>
                                </div>
                                <div class="detail-item">
                                    <span>Port:</span>
                                    <span>\${server.port}</span>
                                </div>
                                \${server.memoryUsage ? \`
                                <div class="detail-item">
                                    <span>Memory:</span>
                                    <span>\${server.memoryUsage} MB</span>
                                </div>
                                \` : ''}
                                \${server.cpuUsage !== undefined ? \`
                                <div class="detail-item">
                                    <span>CPU:</span>
                                    <span>\${server.cpuUsage}%</span>
                                </div>
                                \` : ''}
                            </div>
                            \${server.command ? \`
                            <div style="margin: 8px 0; font-size: 11px; color: var(--vscode-descriptionForeground); font-family: var(--vscode-editor-font-family); word-break: break-all;">
                                Command: \${server.command.substring(0, 80)}\${server.command.length > 80 ? '...' : ''}
                            </div>
                            \` : ''}
                            <div class="server-actions">
                                <button class="btn" onclick="openServer(null, \${server.pid})">
                                    🌐 Open
                                </button>
                                <button class="btn danger" onclick="stopServer(\${server.pid})">
                                    🛑 Stop
                                </button>
                            </div>
                        </div>
                    \`).join('');

                    container.innerHTML = \`<div class="server-grid">\${serverCards}</div>\`;
                }

                function getServerType(server) {
                    const name = server.name.toLowerCase();
                    const port = server.port;
                    
                    if (name.includes('vite') || port === 5173) return 'Vite';
                    if (name.includes('next') || port === 3000) return 'Next.js';
                    if (name.includes('react') && port === 3000) return 'React';
                    if (name.includes('angular') || port === 4200) return 'Angular';
                    if (name.includes('vue') || port === 8080) return 'Vue.js';
                    if (name.includes('webpack')) return 'Webpack';
                    if (name.includes('serve')) return 'Static';
                    if (name.includes('express')) return 'Express';
                    if (name.includes('fastapi') || name.includes('uvicorn')) return 'FastAPI';
                    if (name.includes('django')) return 'Django';
                    if (name.includes('flask')) return 'Flask';
                    if (port === 8000) return 'Development';
                    
                    return 'Dev Server';
                }

                function refreshServers() {
                    vscode.postMessage({ type: 'refresh' });
                }

                function openServer(event, pid) {
                    if (event) {
                        event.preventDefault();
                        event.stopPropagation();
                    }
                    vscode.postMessage({ type: 'openServer', pid });
                }

                function stopServer(pid) {
                    const server = servers.find(s => s.pid === pid);
                    if (server && confirm(\`Stop "\${server.name}"?\`)) {
                        vscode.postMessage({ type: 'stopServer', pid });
                    }
                }

                function openSettings() {
                    vscode.postMessage({ type: 'openSettings' });
                }

                function updateLastScan(time) {
                    const element = document.getElementById('last-scan');
                    if (time) {
                        element.textContent = \`Last scan: \${time}\`;
                    }
                }
            </script>
        </body>
        </html>`;
    }

    private getNonce() {
        let text = '';
        const possible = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
        for (let i = 0; i < 32; i++) {
            text += possible.charAt(Math.floor(Math.random() * possible.length));
        }
        return text;
    }

    dispose() {
        if (this.refreshTimer) {
            clearInterval(this.refreshTimer);
        }
    }
}