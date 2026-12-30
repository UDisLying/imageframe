const { exec, execSync } = require('child_process');
const path = require('path');
const config = require('./config');
const https = require("https");

class System {
    static shutdown() {
        this.execute("sudo shutdown now");
    }

    static reboot() {
        this.execute("sudo shutdown -r now");
    }

    static restartSoftware() {
        this.execute("sudo systemctl restart imageframe");
    }

    static displayOn() {
        this.execute("vcgencmd display_power 1");
    }

    static displayOff() {
        this.execute("vcgencmd display_power 0");
    }

    static getInstalledVersion() {
        if (process.env.NODE_ENV === "development") {
            return "Local Build";
        } else {
            return execSync(
                "git describe --tags --abbrev=0",
                {
                    cwd: config.getProjectBasePath(),
                }
            ).toString()
        }
    }

    static getLatestVersion() {
        return new Promise((resolve, reject) => {
            const request = https.get(`https://api.github.com/repos/${global.__owner}/${global.__repo}/tags`, {
                headers: { "User-Agent": "Node.js" },
            }, (response) => {
                let data = "";
                response.setEncoding('utf8');
                response.on("data", chunk => data += chunk);
                response.on("end", () => {
                    if (response.statusCode !== 200) {
                        return reject(new Error(`GitHub returned HTTP ${response.statusCode}`));
                    }
                    try {
                        const tags = JSON.parse(data);
                        const latestTag = Array.isArray(tags) && tags[0] && tags[0].name;
                        if (typeof latestTag !== 'string' || !latestTag) {
                            return reject(new Error('GitHub returned no release tags'));
                        }
                        resolve(latestTag);
                    } catch (error) {
                        reject(error);
                    }
                });
            });
            request.setTimeout(5000, () => request.destroy(new Error('GitHub version check timed out')));
            request.on('error', reject);
        });
    }

    static update() {
        if (process.env.NODE_ENV === "development") {
            console.log(path.join(config.getScriptPath(), "update.sh"));
        } else {
            exec(
                path.join(config.getScriptPath(), "update.sh"),
                {
                    cwd: config.getProjectBasePath(),
                },
                (error, stdout, stderr) => {
                    if (error) {
                        console.error(`Update failed: ${stderr || error.message}`);
                    }
                }
            )
        }
    }

    static execute(command) {
        if (process.env.NODE_ENV === "development") {
            console.log(command);
        } else {
            exec(command, (error, stdout, stderr) => {
                if (error) {
                    console.error(`exec error: ${error.message}`);
                    return;
                }
                if (stderr) {
                    console.error(stderr);
                }
                console.log(stdout);
            });
        }
    }
}

module.exports = System