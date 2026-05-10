/**
 * Windows Service Manager
 * ติดตั้ง/ถอด backend เป็น Windows Service
 *
 * Usage:
 *   node service.js install     — ติดตั้ง service
 *   node service.js uninstall   — ถอด service
 *   node service.js start       — เริ่ม service
 *   node service.js stop        — หยุด service
 *   node service.js restart     — restart service
 *   node service.js status      — ดูสถานะ
 */

const path = require('path');
const { Service } = require('node-windows');

const svc = new Service({
    name: 'ImageProcessingPeopleCounter',
    description: 'IP Camera Image Processing & People Counting Service — auto-captures and counts people continuously',
    script: path.join(__dirname, 'server.js'),
    nodeOptions: ['--max-old-space-size=4096'],
    env: [
        { name: 'NODE_ENV', value: 'production' },
        { name: 'PORT', value: '5001' },
    ],
    workingDirectory: __dirname,
});

const command = process.argv[2];

switch (command) {
    case 'install':
        console.log('[Service] Installing Windows Service...');
        svc.on('install', () => {
            console.log('[Service] Service installed successfully');
            console.log('[Service] Starting service...');
            svc.start();
        });
        svc.on('alreadyinstalled', () => {
            console.log('[Service] Service is already installed');
        });
        svc.on('start', () => {
            console.log('[Service] Service started');
        });
        svc.on('error', (err) => {
            console.error('[Service] Error:', err);
        });
        svc.install();
        break;

    case 'uninstall':
        console.log('[Service] Uninstalling Windows Service...');
        svc.on('uninstall', () => {
            console.log('[Service] Service uninstalled successfully');
        });
        svc.on('error', (err) => {
            console.error('[Service] Error:', err);
        });
        svc.uninstall();
        break;

    case 'start':
        console.log('[Service] Starting service...');
        svc.on('start', () => {
            console.log('[Service] Service started');
        });
        svc.on('error', (err) => {
            console.error('[Service] Error:', err);
        });
        svc.start();
        break;

    case 'stop':
        console.log('[Service] Stopping service...');
        svc.on('stop', () => {
            console.log('[Service] Service stopped');
        });
        svc.on('error', (err) => {
            console.error('[Service] Error:', err);
        });
        svc.stop();
        break;

    case 'restart':
        console.log('[Service] Restarting service...');
        svc.on('stop', () => {
            console.log('[Service] Service stopped, starting again...');
            svc.start();
        });
        svc.on('start', () => {
            console.log('[Service] Service restarted');
        });
        svc.on('error', (err) => {
            console.error('[Service] Error:', err);
        });
        svc.stop();
        break;

    case 'status':
        console.log('[Service] Service Name:', svc.name);
        console.log('[Service] Exists:', svc.exists);
        break;

    default:
        console.log('Usage: node service.js <command>');
        console.log('');
        console.log('Commands:');
        console.log('  install     Install as Windows Service (auto-start on boot)');
        console.log('  uninstall   Remove Windows Service');
        console.log('  start       Start the service');
        console.log('  stop        Stop the service');
        console.log('  restart     Restart the service');
        console.log('  status      Check service status');
        break;
}
