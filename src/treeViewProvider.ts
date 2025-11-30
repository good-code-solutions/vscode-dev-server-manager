import * as vscode from 'vscode';
import { DevServer, ServerDetector } from './serverDetector';

export class ServerTreeItem extends vscode.TreeItem {
    constructor(
        public readonly server: DevServer,
        public readonly collapsibleState: vscode.TreeItemCollapsibleState
    ) {
        super(server.name, collapsibleState);
        
        const serverType = this.getServerType(server);
        
        // Enhanced tooltip with emojis and better formatting
        this.tooltip = `🌐 ${server.name}\n` +
                      `🔗 ${server.url}\n` +
                      `🆔 PID: ${server.pid}\n` +
                      `🚪 Port: ${server.port}\n` +
                      `⚡ Type: ${serverType}\n\n` +
                      `💡 Click the globe to open in browser\n` +
                      `🛑 Click the stop button to terminate`;
        
        // Better description with port and status
        this.description = `${server.url} ${this.getStatusIcon()}`;
        
        this.contextValue = 'server';
        
        // Dynamic icon based on server type
        this.iconPath = this.getServerIcon(server);
    }
    
    private getServerType(server: DevServer): string {
        const url = server.url.toLowerCase();
        const name = server.name.toLowerCase();
        
        if (name.includes('vite') || server.port === 5173) return 'Vite';
        if (name.includes('next') || server.port === 3000) return 'Next.js';
        if (name.includes('react') && server.port === 3000) return 'React';
        if (name.includes('angular') || server.port === 4200) return 'Angular';
        if (name.includes('vue') || server.port === 8080) return 'Vue.js';
        if (name.includes('webpack')) return 'Webpack';
        if (name.includes('serve')) return 'Static Server';
        if (name.includes('express')) return 'Express';
        if (name.includes('fastapi') || name.includes('uvicorn')) return 'FastAPI';
        if (name.includes('django')) return 'Django';
        if (name.includes('flask')) return 'Flask';
        if (server.port === 8000) return 'Development';
        
        return 'Development Server';
    }
    
    private getStatusIcon(): string {
        return '🟢'; // Always green for now, can be enhanced with health checks
    }
    
    private getServerIcon(server: DevServer): vscode.ThemeIcon {
        const serverType = this.getServerType(server);
        
        switch (serverType) {
            case 'Vite':
                return new vscode.ThemeIcon('rocket', new vscode.ThemeColor('charts.purple'));
            case 'Next.js':
            case 'React':
                return new vscode.ThemeIcon('react', new vscode.ThemeColor('charts.blue'));
            case 'Angular':
                return new vscode.ThemeIcon('triangle-up', new vscode.ThemeColor('charts.red'));
            case 'Vue.js':
                return new vscode.ThemeIcon('vm', new vscode.ThemeColor('charts.green'));
            case 'Webpack':
                return new vscode.ThemeIcon('package', new vscode.ThemeColor('charts.orange'));
            case 'Static Server':
                return new vscode.ThemeIcon('globe', new vscode.ThemeColor('charts.yellow'));
            case 'Express':
                return new vscode.ThemeIcon('server', new vscode.ThemeColor('charts.green'));
            case 'FastAPI':
                return new vscode.ThemeIcon('zap', new vscode.ThemeColor('charts.green'));
            case 'Django':
            case 'Flask':
                return new vscode.ThemeIcon('symbol-method', new vscode.ThemeColor('charts.green'));
            default:
                return new vscode.ThemeIcon('globe', new vscode.ThemeColor('charts.blue'));
        }
    }
}

export class NoServersTreeItem extends vscode.TreeItem {
    constructor() {
        super('No development servers found', vscode.TreeItemCollapsibleState.None);
        this.description = '🔍 Scanning for servers...';
        this.tooltip = '🚀 Start a development server and it will appear here automatically!\n\n' +
                      '💡 Supported servers: Vite, Next.js, React, Angular, Vue.js, Express, and more\n' +
                      '⚙️ Check settings to adjust scan mode and refresh rate';
        this.iconPath = new vscode.ThemeIcon('search', new vscode.ThemeColor('disabledForeground'));
        this.contextValue = 'noServers';
    }
}

export class ScanningTreeItem extends vscode.TreeItem {
    constructor() {
        super('🔍 Scanning for servers...', vscode.TreeItemCollapsibleState.None);
        this.description = 'Please wait';
        this.iconPath = new vscode.ThemeIcon('loading~spin', new vscode.ThemeColor('charts.blue'));
        this.contextValue = 'scanning';
    }
}

export class DevServerTreeProvider implements vscode.TreeDataProvider<ServerTreeItem | NoServersTreeItem | ScanningTreeItem> {
    private _onDidChangeTreeData: vscode.EventEmitter<ServerTreeItem | NoServersTreeItem | ScanningTreeItem | undefined | null | void> = new vscode.EventEmitter<ServerTreeItem | NoServersTreeItem | ScanningTreeItem | undefined | null | void>();
    readonly onDidChangeTreeData: vscode.Event<ServerTreeItem | NoServersTreeItem | ScanningTreeItem | undefined | null | void> = this._onDidChangeTreeData.event;

    private servers: DevServer[] = [];
    private serverDetector: ServerDetector;
    private refreshTimer: NodeJS.Timeout | undefined;
    private isScanning: boolean = false;
    private lastScanTime: Date | null = null;

    constructor() {
        this.serverDetector = new ServerDetector();
        this.startAutoRefresh();
    }

    refresh(): void {
        this.detectServers();
    }

    private async detectServers(): Promise<void> {
        if (this.isScanning) {
            return; // Prevent overlapping scans
        }
        
        try {
            this.isScanning = true;
            this._onDidChangeTreeData.fire(); // Show scanning state
            
            const newServers = await this.serverDetector.detectServers();
            
            // Check for changes to avoid unnecessary updates
            const hasChanges = this.serversChanged(this.servers, newServers);
            
            if (hasChanges) {
                this.servers = newServers;
                this.lastScanTime = new Date();
                
                // Show notification for new servers
                const currentServerPorts = new Set(this.servers.map(s => s.port));
                const previousServerPorts = new Set(this.servers.map(s => s.port));
                
                newServers.forEach(server => {
                    if (!previousServerPorts.has(server.port)) {
                        vscode.window.showInformationMessage(
                            `🚀 New dev server detected: ${server.name} on ${server.url}`,
                            'Open'
                        ).then(selection => {
                            if (selection === 'Open') {
                                this.openServer(new ServerTreeItem(server, vscode.TreeItemCollapsibleState.None));
                            }
                        });
                    }
                });
            }
            
            this.isScanning = false;
            this._onDidChangeTreeData.fire();
            
        } catch (error) {
            this.isScanning = false;
            console.error('Error detecting servers:', error);
            vscode.window.showErrorMessage(`Failed to detect development servers: ${error}`);
            this._onDidChangeTreeData.fire();
        }
    }
    
    private serversChanged(oldServers: DevServer[], newServers: DevServer[]): boolean {
        if (oldServers.length !== newServers.length) {
            return true;
        }
        
        const oldPids = new Set(oldServers.map(s => s.pid));
        const newPids = new Set(newServers.map(s => s.pid));
        
        return !this.setsEqual(oldPids, newPids);
    }
    
    private setsEqual<T>(set1: Set<T>, set2: Set<T>): boolean {
        if (set1.size !== set2.size) {
            return false;
        }
        for (const item of set1) {
            if (!set2.has(item)) {
                return false;
            }
        }
        return true;
    }

    private startAutoRefresh(): void {
        const config = vscode.workspace.getConfiguration('devServerManager');
        const interval = config.get('refreshInterval', 5000);
        
        // Clear existing timer
        if (this.refreshTimer) {
            clearInterval(this.refreshTimer);
        }
        
        this.refreshTimer = setInterval(() => {
            this.detectServers();
        }, interval);
        
        // Initial detection
        this.detectServers();
    }

    getTreeItem(element: ServerTreeItem | NoServersTreeItem | ScanningTreeItem): vscode.TreeItem {
        return element;
    }

    getChildren(element?: ServerTreeItem | NoServersTreeItem | ScanningTreeItem): Thenable<(ServerTreeItem | NoServersTreeItem | ScanningTreeItem)[]> {
        if (!element) {
            // Root level
            if (this.isScanning && this.servers.length === 0) {
                return Promise.resolve([new ScanningTreeItem()]);
            }
            
            if (this.servers.length === 0) {
                return Promise.resolve([new NoServersTreeItem()]);
            }
            
            return Promise.resolve(
                this.servers
                    .sort((a, b) => a.port - b.port) // Sort by port number
                    .map(server => 
                        new ServerTreeItem(server, vscode.TreeItemCollapsibleState.None)
                    )
            );
        }
        
        // No children for any items
        return Promise.resolve([]);
    }

    async openServer(item: ServerTreeItem): Promise<void> {
        try {
            const uri = vscode.Uri.parse(item.server.url);
            await vscode.env.openExternal(uri);
            
            // Show a nicer notification with server type
            const serverType = (item as any).getServerType ? (item as any).getServerType(item.server) : 'Server';
            vscode.window.showInformationMessage(
                `🚀 Opened ${serverType}: ${item.server.name}`,
                {detail: `Browser opened to ${item.server.url}`}
            );
        } catch (error) {
            vscode.window.showErrorMessage(
                `❌ Failed to open ${item.server.name}`, 
                {detail: `Error: ${error}`}
            );
        }
    }

    async stopServer(item: ServerTreeItem): Promise<void> {
        try {
            // Show progress indication
            const progress = vscode.window.withProgress({
                location: vscode.ProgressLocation.Notification,
                title: `Stopping ${item.server.name}...`,
                cancellable: false
            }, async () => {
                const success = await this.serverDetector.stopServer(item.server.pid);
                return success;
            });
            
            const success = await progress;
            
            if (success) {
                // Remove from local list immediately for better UX
                this.servers = this.servers.filter(s => s.pid !== item.server.pid);
                this._onDidChangeTreeData.fire();
                
                vscode.window.showInformationMessage(
                    `🛑 Stopped ${item.server.name}`,
                    {detail: `Server on port ${item.server.port} has been terminated (PID: ${item.server.pid})`}
                );
                
                // Refresh after a short delay to confirm
                setTimeout(() => this.refresh(), 500);
            } else {
                vscode.window.showErrorMessage(
                    `❌ Failed to stop ${item.server.name}`,
                    {detail: 'The server process could not be terminated. It may have already stopped or require manual intervention.'}
                );
            }
        } catch (error) {
            vscode.window.showErrorMessage(
                `❌ Error stopping ${item.server.name}`,
                {detail: `${error}`}
            );
        }
    }

    dispose(): void {
        if (this.refreshTimer) {
            clearInterval(this.refreshTimer);
        }
    }
}