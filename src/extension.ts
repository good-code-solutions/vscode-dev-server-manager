import * as vscode from 'vscode';
import { DevServerTreeProvider, ServerTreeItem } from './treeViewProvider';
import { DashboardProvider } from './dashboardProvider';

export function activate(context: vscode.ExtensionContext) {
    const treeDataProvider = new DevServerTreeProvider();
    let dashboardPanel: vscode.WebviewPanel | undefined;
    
    // Register the tree view
    const treeView = vscode.window.createTreeView('devServerManager', {
        treeDataProvider: treeDataProvider,
        showCollapseAll: false
    });

    // Register the dashboard provider
    const dashboardProvider = new DashboardProvider(context.extensionUri);

    // Create status bar item
    const statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
    statusBarItem.text = "$(server) Dev Servers";
    statusBarItem.command = 'devServerManager.openDashboard';
    statusBarItem.tooltip = 'Open Dev Server Dashboard';
    statusBarItem.show();

    // Register commands
    const refreshCommand = vscode.commands.registerCommand('devServerManager.refresh', () => {
        treeDataProvider.refresh();
        vscode.window.showInformationMessage('Dev servers refreshed');
    });

    const openServerCommand = vscode.commands.registerCommand('devServerManager.openServer', (item: ServerTreeItem) => {
        if (item && item.server) {
            treeDataProvider.openServer(item);
        }
    });

    const stopServerCommand = vscode.commands.registerCommand('devServerManager.stopServer', async (item: ServerTreeItem) => {
        if (item && item.server) {
            const confirmation = await vscode.window.showWarningMessage(
                `🛑 Stop "${item.server.name}"?`,
                {
                    detail: `This will terminate the server process running on port ${item.server.port} (PID: ${item.server.pid})`,
                    modal: true
                },
                'Stop Server',
                'Cancel'
            );
            
            if (confirmation === 'Stop Server') {
                treeDataProvider.stopServer(item);
            }
        }
    });

    const openSettingsCommand = vscode.commands.registerCommand('devServerManager.openSettings', () => {
        vscode.commands.executeCommand('workbench.action.openSettings', 'devServerManager');
    });

    const openDashboardCommand = vscode.commands.registerCommand('devServerManager.openDashboard', () => {
        // If dashboard is already open, focus it
        if (dashboardPanel) {
            dashboardPanel.reveal(vscode.ViewColumn.One);
            return;
        }
        
        // Create new dashboard panel
        dashboardPanel = vscode.window.createWebviewPanel(
            'devServerDashboard',
            '📊 Dev Server Dashboard',
            vscode.ViewColumn.One,
            {
                enableScripts: true,
                localResourceRoots: [context.extensionUri]
            }
        );
        
        // Create separate detector for the dashboard
        const dashboardDetector = new (require('./serverDetector').ServerDetector)();
        let currentServers: any[] = [];
        
        // Generate HTML for the dashboard
        const getHtmlForWebview = (webview: vscode.Webview) => {
            const nonce = getNonce();
            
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
                    .btn.danger {
                        background: var(--vscode-errorForeground);
                        color: var(--vscode-editor-background);
                    }
                    .btn.danger:hover {
                        opacity: 0.8;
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
                        font-weight: 500;
                        word-break: break-all;
                        margin-bottom: 12px;
                        display: block;
                        cursor: pointer;
                        padding: 6px 8px;
                        background: var(--vscode-textCodeBlock-background);
                        border-radius: 4px;
                        border: 1px solid transparent;
                        transition: all 0.2s ease;
                    }
                    .server-url:hover {
                        text-decoration: underline;
                        background: var(--vscode-list-hoverBackground);
                        border-color: var(--vscode-focusBorder);
                        transform: translateY(-1px);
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
                    .command-info {
                        margin: 12px 0;
                        padding: 8px;
                        background: var(--vscode-editor-background);
                        border-radius: 4px;
                        border-left: 3px solid var(--vscode-focusBorder);
                        font-size: 11px;
                        color: var(--vscode-descriptionForeground);
                        max-height: 60px;
                        overflow-y: auto;
                    }
                    .command-info strong {
                        color: var(--vscode-foreground);
                        font-size: 10px;
                        text-transform: uppercase;
                        letter-spacing: 0.5px;
                    }
                    .command-info code {
                        font-family: var(--vscode-editor-font-family);
                        font-size: 10px;
                        color: var(--vscode-textPreformat-foreground);
                        word-break: break-all;
                        white-space: pre-wrap;
                        line-height: 1.4;
                        display: block;
                        margin-top: 4px;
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
                    <button class="btn" id="refresh-btn">
                        🔄 Refresh
                    </button>
                    <button class="btn secondary" id="settings-btn">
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
                            servers = message.servers || [];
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
                                        \${server.name || 'Unknown Server'}
                                    </div>
                                    <div class="server-type">\${getServerType(server)}</div>
                                </div>
                                <div class="server-url" data-pid="\${server.pid}">\${server.url || 'Unknown URL'}</div>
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
                                <div class="command-info" title="\${server.command}">
                                    <strong>Command:</strong><br>
                                    <code>\${server.command}</code>
                                </div>
                                \` : ''}
                            </div>
                        \`).join('');

                        container.innerHTML = \`<div class="server-grid">\${serverCards}</div>\`;
                        
                        // Re-setup event listeners after updating DOM
                        setupEventListeners();
                    }

                    function getServerType(server) {
                        const name = (server.name || '').toLowerCase();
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

                    function openServer(pid) {
                        vscode.postMessage({ type: 'openServer', pid: pid });
                    }

                    function openSettings() {
                        vscode.postMessage({ type: 'openSettings' });
                    }

                    function setupEventListeners() {
                        // Setup refresh button
                        const refreshBtn = document.getElementById('refresh-btn');
                        if (refreshBtn) {
                            refreshBtn.addEventListener('click', refreshServers);
                        }

                        // Setup settings button
                        const settingsBtn = document.getElementById('settings-btn');
                        if (settingsBtn) {
                            settingsBtn.addEventListener('click', openSettings);
                        }

                        // Setup server URL click handling
                        const container = document.getElementById('server-container');
                        if (container) {
                            container.addEventListener('click', function(event) {
                                const target = event.target;
                                
                                // Handle server URL clicks - open in browser
                                if (target.classList.contains('server-url')) {
                                    event.preventDefault();
                                    event.stopPropagation();
                                    const pid = parseInt(target.getAttribute('data-pid'));
                                    if (pid) {
                                        openServer(pid);
                                    }
                                    return;
                                }
                            });
                        }
                    }

                    function updateLastScan(time) {
                        const element = document.getElementById('last-scan');
                        if (time && element) {
                            element.textContent = \`Last scan: \${time}\`;
                        }
                    }

                    // Initial setup
                    setupEventListeners();
                    refreshServers();
                </script>
            </body>
            </html>`;
        };
        
        function getNonce() {
            let text = '';
            const possible = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
            for (let i = 0; i < 32; i++) {
                text += possible.charAt(Math.floor(Math.random() * possible.length));
            }
            return text;
        }
        
        dashboardPanel.webview.html = getHtmlForWebview(dashboardPanel.webview);
        
        // Handle webview messages
        dashboardPanel.webview.onDidReceiveMessage(async message => {
            console.log('Dashboard received message:', message);
            
            switch (message.type) {
                case 'refresh':
                    currentServers = await dashboardDetector.detectServers();
                    dashboardPanel?.webview.postMessage({
                        type: 'updateServers',
                        servers: currentServers,
                        lastScanTime: new Date().toLocaleString()
                    });
                    treeDataProvider.refresh();
                    break;
                    
                case 'openServer':
                    const server = currentServers.find((s: any) => s.pid === message.pid);
                    if (server && server.url) {
                        try {
                            await vscode.env.openExternal(vscode.Uri.parse(server.url));
                            vscode.window.showInformationMessage(`🌐 Opened ${server.name}`);
                        } catch (error) {
                            vscode.window.showErrorMessage(`❌ Failed to open ${server.url}: ${error}`);
                        }
                    } else {
                        vscode.window.showErrorMessage('❌ Server not found or URL unavailable');
                    }
                    break;
                    
                case 'openSettings':
                    vscode.commands.executeCommand('workbench.action.openSettings', 'devServerManager');
                    break;
            }
        });
        
        // Update servers periodically
        const updateServers = async () => {
            try {
                currentServers = await dashboardDetector.detectServers();
                dashboardPanel?.webview.postMessage({
                    type: 'updateServers',
                    servers: currentServers,
                    lastScanTime: new Date().toLocaleString()
                });
            } catch (error) {
                console.error('Error updating servers:', error);
            }
        };
        
        // Initial load
        updateServers();
        const updateInterval = setInterval(updateServers, 5000);
        
        dashboardPanel.onDidDispose(() => {
            clearInterval(updateInterval);
            dashboardPanel = undefined; // Reset the reference
        });
    });

    // Listen for configuration changes
    const configChangeListener = vscode.workspace.onDidChangeConfiguration(event => {
        if (event.affectsConfiguration('devServerManager')) {
            treeDataProvider.refresh();
            vscode.window.showInformationMessage('Dev Server Manager configuration updated');
        }
    });

    // Add to subscriptions for cleanup
    context.subscriptions.push(
        treeView,
        refreshCommand,
        openServerCommand,
        stopServerCommand,
        openSettingsCommand,
        openDashboardCommand,
        statusBarItem,
        configChangeListener,
        treeDataProvider,
        dashboardProvider
    );

    // Show welcome message with helpful tips
    vscode.window.showInformationMessage(
        '🚀 Dev Server Manager is now active!',
        'View Servers',
        'Settings'
    ).then(selection => {
        if (selection === 'View Servers') {
            vscode.commands.executeCommand('devServerManager.focus');
        } else if (selection === 'Settings') {
            vscode.commands.executeCommand('devServerManager.openSettings');
        }
    });
}

export function deactivate() {
    // Cleanup is handled by subscriptions
}