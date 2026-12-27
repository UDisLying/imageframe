const express = require('express');
const { promisify } = require('util');
const { execFile: execFileCallback } = require('child_process');
const si = require('systeminformation');
const router = express.Router();
const system = require('../util/system');
const execFile = promisify(execFileCallback);

async function getMainDisplay() {
    try {
        const { stdout } = await execFile('fbset', ['-s'], {
            encoding: 'utf8',
            timeout: 2000,
        });
        const match = stdout.match(/geometry\s+(\d+)\s+(\d+)/);
        if (match) {
            return {
                currentResX: parseInt(match[1], 10),
                currentResY: parseInt(match[2], 10),
            };
        }
        return { currentResX: 0, currentResY: 0 };
    } catch (error) {
        const graphics = await si.graphics();
        const displays = graphics.displays;
        return displays.find(display => display.main)
            || displays[0]
            || { currentResX: 0, currentResY: 0 };
    }
}

router.get('/', function (req, res) {
    res.render('system', {
        title: res.__('System'),
        page: 'system',
        currVersion: system.getInstalledVersion().trim(),
    });
});

router.get('/latest-version', async function(req, res) {
    try {
        const version = await system.getLatestVersion();
        res.json({ version });
    } catch (error) {
        console.error('Failed to check the latest imageframe version:', error);
        res.status(503).json({ error: res.__('VersionCheckFailed') });
    }
});

router.get('/metrics', async (req, res) => {
    try {
        const [cpu, mem, disks, networkInterfaces, networkStats, temp, os, mainDisplay] = await Promise.all([
            si.currentLoad(),
            si.mem(),
            si.fsSize(),
            si.networkInterfaces(),
            si.networkStats(),
            si.cpuTemperature(),
            si.osInfo(),
            getMainDisplay(),
        ]);
        const time = si.time();

        let rootFs = disks.find(disk => disk.mount === '/' || disk.mount === 'C:\\');
        if (!rootFs) {
            if (disks.length > 0) {
                rootFs = disks[0];
            } else {
                rootFs = {
                    size: 0,
                    used: 0,
                }
            }
        }

        let mainNetworkStats = networkStats.find(network => network.rx_sec > 0 || network.tx_sec > 0);
        if (!mainNetworkStats) {
            if (networkStats.length > 0) {
                mainNetworkStats = networkStats[0];
            } else {
                mainNetworkStats = {
                    rx_sec: 0,
                    tx_sec: 0,
                }
            }
        }

        let defaultNetworkInterface = networkInterfaces.find(network => network.default);
        if (!defaultNetworkInterface) {
            if (networkInterfaces.length > 0) {
                defaultNetworkInterface = networkInterfaces[0];
            } else {
                defaultNetworkInterface = {
                    ip4: "127.0.0.1"
                }
            }
        }

        const kbFactor = 1024 ** 1;
        const gbFactor = 1024 ** 3;

        res.json({
            cpu: {
                load: cpu.currentLoad.toFixed(2),
            },
            memory: {
                total: (mem.total / gbFactor).toFixed(2),
                used: ((mem.total - mem.available) / gbFactor).toFixed(2),
            },
            disk: {
                total: Math.round(rootFs.size / gbFactor), // in GB
                used: Math.round(rootFs.used / gbFactor),
            },
            network: {
                download: (mainNetworkStats.rx_sec / kbFactor).toFixed(2),
                upload: (mainNetworkStats.tx_sec / kbFactor).toFixed(2),
                addr: defaultNetworkInterface.ip4,
            },
            temperature: temp.main ? temp.main.toFixed(2) : 'N/A',
            uptime: (time.uptime / 3600).toFixed(2), // in hours
            display: {
                width: mainDisplay.currentResX,
                height: mainDisplay.currentResY,
            },
            os: {
                name: os.distro,
                architecture: os.arch,
                hostname: os.hostname,
            }
        });
    } catch (err) {
        console.error('Failed to fetch system metrics:', err);
        res.status(500).json({ error: 'Failed to fetch system metrics' });
    }
});

module.exports = router;