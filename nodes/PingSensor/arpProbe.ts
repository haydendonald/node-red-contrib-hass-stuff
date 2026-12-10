import { execFile } from "child_process";
import { isIPv4 } from "net";
import { createSocket } from "dgram";
import { readFileSync } from "fs";

interface ExecResult {
    code: number | string | null; //Exit code, or an error code like ENOENT when the binary could not run
    stdout: string;
}

//Run a command without a shell so user input can never be interpreted as shell syntax
function run(file: string, args: string[], timeoutMs: number): Promise<ExecResult> {
    return new Promise((resolve) => {
        execFile(file, args, { timeout: timeoutMs }, (error, stdout) => {
            if (!error) { return resolve({ code: 0, stdout: stdout.toString() }); }
            const err = error as NodeJS.ErrnoException & { code?: number | string };
            resolve({ code: err.code ?? null, stdout: (stdout || "").toString() });
        });
    });
}

//Send a single UDP packet so the kernel resolves (or re-checks) the device's ARP entry
function nudge(ip: string): Promise<void> {
    return new Promise((resolve) => {
        const s = createSocket("udp4");
        const done = () => { try { s.close(); } catch { } resolve(); };
        s.on("error", done);
        s.send(Buffer.from([0]), 9, ip, () => done());
    });
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

//Cache whether arping is usable so we don't spawn a failing process every interval
let arpingUsable: boolean | undefined;

//Only trust iputils arping, other builds (busybox, habets) use different flags and exit codes
async function checkArping(): Promise<boolean> {
    if (arpingUsable !== undefined) { return arpingUsable; }
    const res = await new Promise<string>((resolve) => {
        execFile("arping", ["-V"], { timeout: 2000 }, (_err, stdout, stderr) => resolve(`${stdout || ""}${stderr || ""}`));
    });
    arpingUsable = /iputils/i.test(res);
    return arpingUsable;
}

//Active probe using arping. Returns undefined if arping isn't available or permitted
async function probeArping(ip: string, timeoutSec: number): Promise<boolean | undefined> {
    //Only use arping on Linux (iputils). Other arping builds use different flags and exit codes
    if (process.platform !== "linux" || !(await checkArping())) { return undefined; }

    const res = await run("arping", ["-c", "1", "-w", `${timeoutSec}`, ip], (timeoutSec + 2) * 1000);

    //Binary missing, not permitted, or killed by our timeout: treat arping as unusable/unknown
    if (typeof res.code === "string" || res.code === null) {
        if (res.code === "ENOENT" || res.code === "EACCES" || res.code === "EPERM") { arpingUsable = false; }
        return undefined;
    }

    //Exit code 2 from iputils arping means an error (eg. no permission to open a raw socket)
    if (res.code === 2) {
        arpingUsable = false;
        return undefined;
    }

    return res.code === 0;
}

//Passive check of the OS neighbour (ARP) table
async function probeNeighbourTable(ip: string): Promise<boolean> {
    await nudge(ip);
    await sleep(500);

    if (process.platform === "linux") {
        const res = await run("ip", ["neigh", "show", ip], 2000);
        if (res.code === 0) {
            //Example: "192.168.1.10 dev eth0 lladdr aa:bb:cc:dd:ee:ff REACHABLE"
            const line = res.stdout.trim().split("\n")[0] || "";
            const state = line.trim().split(/\s+/).pop() || "";
            return ["REACHABLE", "DELAY", "PROBE"].includes(state);
        }
        //Fall back to /proc for systems without the ip command (eg. some busybox images)
        try {
            const table = readFileSync("/proc/net/arp", "utf8");
            for (const row of table.split("\n").slice(1)) {
                const cols = row.trim().split(/\s+/);
                //Columns: IP, HW type, Flags, HW address, Mask, Device. Flags 0x2 = complete
                if (cols[0] === ip) { return (parseInt(cols[2], 16) & 0x2) !== 0 && cols[3] !== "00:00:00:00:00:00"; }
            }
        } catch { }
        return false;
    }

    //macOS / BSD / Windows: "arp -n <ip>" on unix, "arp -a <ip>" on windows
    const args = process.platform === "win32" ? ["-a", ip] : ["-n", ip];
    const res = await run("arp", args, 2000);
    if (res.code !== 0) { return false; }
    return /([0-9a-f]{1,2}[:-]){5}[0-9a-f]{1,2}/i.test(res.stdout) && !/incomplete/i.test(res.stdout);
}

const warnedNotIPv4 = new Set<string>();

/**
 * Check if a device responds to ARP.
 * Uses arping if available (active check), otherwise the OS neighbour table.
 * Only works for IPv4 addresses on the same subnet.
 */
export async function probeArp(ip: string, timeoutSec: number, warn?: (msg: string) => void): Promise<boolean> {
    if (!isIPv4(ip)) {
        if (!warnedNotIPv4.has(ip)) {
            warnedNotIPv4.add(ip);
            warn?.(`ARP check skipped: "${ip}" is not an IPv4 address`);
        }
        return false;
    }

    const arping = await probeArping(ip, timeoutSec);
    if (arping !== undefined) { return arping; }
    return probeNeighbourTable(ip);
}
