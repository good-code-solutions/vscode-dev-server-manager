import * as vscode from 'vscode';
import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

export interface DevServer {
    name: string;
    url: string;
    pid: number;
    port: number;
    command: string;
    startTime?: Date;
    memoryUsage?: number;
    cpuUsage?: number;
}

export class ServerDetector {
    private lastScanTime: number = 0;
    private cachedServers: DevServer[] = [];
    private readonly CACHE_DURATION_MS = 3000; // 3 seconds cache

    private getConfig() {
        return vscode.workspace.getConfiguration('devServerManager');
    }
    
    
    private generatePortRange(start: number, end: number): number[] {
        const ports: number[] = [];
        for (let port = start; port <= end; port++) {
            ports.push(port);
        }
        return ports;
    }
    
    private get commandPatterns(): string[] {
        return this.getConfig().get<string[]>('commandPatterns') || ['npm', 'yarn', 'node', 'python', 'serve', 'webpack', 'vite'];
    }

    async detectServers(): Promise<DevServer[]> {
        const now = Date.now();
        const config = this.getConfig();
        const scanThrottling = config.get<boolean>('scanThrottling', true);
        
        // Return cached results if within cache duration and throttling is enabled
        if (scanThrottling && now - this.lastScanTime < this.CACHE_DURATION_MS && this.cachedServers.length > 0) {
            console.log('🔄 Using cached server results');
            return this.cachedServers;
        }

        const servers: DevServer[] = [];
        
        try {
            const config = this.getConfig();
            const commonPorts = config.get<number[]>('commonPorts', [
                3000, 3001, 3002, 3003, 3004, 3005, 3006, 3007, 3008, 3009,
                5173, 5174, 5175, 5176, 5177, 5178, 5179, 5180, 5181, 5182,
                4200, 4201, 4202, 4203, 4204, 4205, 4206, 4207, 4208, 4209,
                8000, 8001, 8002, 8003, 8004, 8005, 8006, 8007, 8008, 8009,
                8080, 8081, 8082, 8083, 8084, 8085, 8086, 8087, 8088, 8089
            ]);
            const enableFullScan = config.get<boolean>('enableFullScan', false);
            const scanThrottling = config.get<boolean>('scanThrottling', true);
            
            let portsToScan: number[] = [];
            
            if (enableFullScan) {
                console.log('🔍 Starting full port range detection...');
                console.log('📡 Port range: 3000 - 9999');
                portsToScan = this.generatePortRange(3000, 9999);
            } else {
                console.log('🔍 Starting smart detection on common ports...');
                console.log(`📡 Scanning ${commonPorts.length} common dev ports`);
                portsToScan = [...commonPorts];
            }
            
            console.log(`🔎 Scanning ${portsToScan.length} ports...`);
            
            // Optimized scanning with better concurrency control
            const maxConcurrent = enableFullScan ? Math.min(10, portsToScan.length) : Math.min(6, portsToScan.length);
            const batches = this.chunkArray(portsToScan, maxConcurrent);
            
            for (const batch of batches) {
                const batchPromises = batch.map(async (port) => {
                    try {
                        // Add slight delay for throttling if enabled
                        if (scanThrottling && enableFullScan) {
                            await new Promise(resolve => setTimeout(resolve, 5));
                        }
                        
                        const processOnPort = await this.getProcessOnPort(port);
                        
                        if (processOnPort) {
                            const isDevServer = this.isDevServerProcess(processOnPort);
                            
                            if (isDevServer) {
                                const serverName = await this.inferServerName(processOnPort, port);
                                const processDetails = await this.getDetailedProcessInfo(processOnPort.pid);
                                console.log(`✅ Found dev server: ${serverName} on port ${port}`);
                                return {
                                    name: serverName,
                                    url: `http://localhost:${port}`,
                                    pid: processOnPort.pid,
                                    port: port,
                                    command: processOnPort.command,
                                    ...processDetails
                                };
                            }
                        }
                    } catch (error) {
                        // Silently ignore individual port errors
                    }
                    return null;
                });
                
                const batchResults = await Promise.all(batchPromises);
                servers.push(...batchResults.filter(server => server !== null) as DevServer[]);
                
                // Add small delay between batches if throttling is enabled
                if (scanThrottling && batches.length > 1) {
                    await new Promise(resolve => setTimeout(resolve, 10));
                }
            }
            
            console.log(`🎯 Detection complete. Found ${servers.length} dev servers`);
            servers.forEach(server => {
                console.log(`  • ${server.name} - ${server.url} (PID: ${server.pid})`);
            });
            
            // Update cache
            this.cachedServers = servers;
            this.lastScanTime = now;
            
        } catch (error) {
            console.error('❌ Error detecting servers:', error);
        }

        return servers;
    }
    
    private chunkArray<T>(array: T[], chunkSize: number): T[][] {
        const chunks: T[][] = [];
        for (let i = 0; i < array.length; i += chunkSize) {
            chunks.push(array.slice(i, i + chunkSize));
        }
        return chunks;
    }

    private async getRunningProcesses(): Promise<any[]> {
        const platform = process.platform;
        
        try {
            if (platform === 'win32') {
                const { stdout } = await execAsync('tasklist /fo csv');
                return this.parseWindowsProcesses(stdout);
            } else {
                const { stdout } = await execAsync('ps aux');
                return this.parseUnixProcesses(stdout);
            }
        } catch (error) {
            console.error('Error getting running processes:', error);
            return [];
        }
    }

    private async getProcessOnPort(port: number): Promise<{ pid: number, command: string } | null> {
        const platform = process.platform;
        
        try {
            if (platform === 'win32') {
                const { stdout } = await execAsync(`netstat -ano | findstr :${port}`);
                const match = stdout.match(/LISTENING\s+(\d+)/);
                if (match) {
                    const pid = parseInt(match[1]);
                    const processInfo = await this.getProcessInfo(pid);
                    return { pid, command: processInfo };
                }
            } else {
                const { stdout } = await execAsync(`lsof -i :${port} -t`);
                const pid = parseInt(stdout.trim());
                if (!isNaN(pid)) {
                    const { stdout: psOutput } = await execAsync(`ps -p ${pid} -o command=`);
                    return { pid, command: psOutput.trim() };
                }
            }
        } catch (error) {
            // Port not in use or command failed
        }
        
        return null;
    }

    private async getProcessInfo(pid: number): Promise<string> {
        const platform = process.platform;
        
        try {
            if (platform === 'win32') {
                const { stdout } = await execAsync(`tasklist /fi "pid eq ${pid}" /fo csv`);
                const lines = stdout.split('\n');
                if (lines.length > 1) {
                    const columns = lines[1].split(',');
                    return columns[0]?.replace(/"/g, '') || '';
                }
            } else {
                const { stdout } = await execAsync(`ps -p ${pid} -o command=`);
                return stdout.trim();
            }
        } catch (error) {
            console.error('Error getting process info:', error);
        }
        
        return '';
    }

    private async getDetailedProcessInfo(pid: number): Promise<{startTime?: Date, memoryUsage?: number, cpuUsage?: number}> {
        const platform = process.platform;
        
        try {
            if (platform === 'win32') {
                // Windows process details
                const { stdout } = await execAsync(`wmic process where processid=${pid} get CreationDate,WorkingSetSize,PageFileUsage /format:csv`);
                // Parse Windows output (simplified)
                return { memoryUsage: 0, cpuUsage: 0 };
            } else {
                // Unix-like systems
                const { stdout } = await execAsync(`ps -o lstart,rss,pcpu -p ${pid}`);
                const lines = stdout.trim().split('\n');
                if (lines.length > 1) {
                    const data = lines[1].trim().split(/\s+/);
                    const memoryKB = parseInt(data[data.length - 2]) || 0;
                    const cpuPercent = parseFloat(data[data.length - 1]) || 0;
                    
                    // Parse start time (simplified - just return current time for now)
                    const startTime = new Date();
                    
                    return {
                        memoryUsage: Math.round(memoryKB / 1024), // Convert to MB
                        cpuUsage: cpuPercent,
                        startTime
                    };
                }
            }
        } catch (error) {
            console.log('Could not get detailed process info:', error);
        }
        
        return {};
    }

    private isDevServerProcess(process: { command: string }): boolean {
        const command = process.command.toLowerCase();
        
        // Check for specific dev server tools
        if (command.includes('webpack-dev-server') || 
            command.includes('vite') || 
            command.includes('live-server') ||
            command.includes('http-server') ||
            command.includes('serve') ||
            command.includes('next') ||
            command.includes('nuxt') ||
            command.includes('gatsby') ||
            command.includes('angular') ||
            command.includes('ng serve')) {
            return true;
        }
        
        // Check for common dev patterns with command patterns
        return this.commandPatterns.some(pattern => {
            const patternMatch = command.includes(pattern.toLowerCase());
            if (!patternMatch) return false;
            
            // More permissive matching - if it's a known tool, likely a dev server
            return command.includes('dev') || 
                   command.includes('serve') || 
                   command.includes('start') || 
                   command.includes('server') ||
                   command.includes('run') ||
                   pattern === 'vite' ||
                   pattern === 'node';
        });
    }

    private async inferServerName(process: { command: string }, port: number): Promise<string> {
        const workspaceFolders = vscode.workspace.workspaceFolders;
        
        // Try to match with workspace folder
        if (workspaceFolders) {
            for (const folder of workspaceFolders) {
                const folderName = folder.name;
                if (process.command.includes(folder.uri.fsPath)) {
                    return folderName;
                }
            }
        }

        // Extract project name from common patterns
        const npmMatch = process.command.match(/npm.*(?:run|start)\s+(\w+)/);
        if (npmMatch) {
            return `npm:${npmMatch[1]}`;
        }

        const nodeMatch = process.command.match(/node.*\/([^\/\s]+)\.js/);
        if (nodeMatch) {
            return nodeMatch[1];
        }

        // Fallback to port-based name
        return `Server:${port}`;
    }

    private parseWindowsProcesses(stdout: string): any[] {
        const lines = stdout.split('\n').slice(1); // Skip header
        return lines.map(line => {
            const columns = line.split(',');
            return {
                name: columns[0]?.replace(/"/g, ''),
                pid: parseInt(columns[1]?.replace(/"/g, '') || '0')
            };
        }).filter(p => p.pid > 0);
    }

    private parseUnixProcesses(stdout: string): any[] {
        const lines = stdout.split('\n').slice(1); // Skip header
        return lines.map(line => {
            const parts = line.trim().split(/\s+/);
            return {
                pid: parseInt(parts[1] || '0'),
                command: parts.slice(10).join(' ')
            };
        }).filter(p => p.pid > 0);
    }

    async stopServer(pid: number): Promise<boolean> {
        const platform = process.platform;
        
        try {
            if (platform === 'win32') {
                await execAsync(`taskkill /pid ${pid} /f`);
            } else {
                await execAsync(`kill ${pid}`);
            }
            return true;
        } catch (error) {
            console.error('Error stopping server:', error);
            try {
                // Try force kill
                if (platform === 'win32') {
                    await execAsync(`taskkill /pid ${pid} /f`);
                } else {
                    await execAsync(`kill -9 ${pid}`);
                }
                return true;
            } catch (forceError) {
                console.error('Error force stopping server:', forceError);
                return false;
            }
        }
    }
}