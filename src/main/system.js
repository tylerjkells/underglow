// The system widget (widgets/system.html): how busy the PC is. The processor and memory are read here every two
// seconds; the graphics card and the network by Underglow's own helper (helpers/underglow-stats.ps1), which runs only while the
// widget is open; the disks once a minute. Nothing leaves the PC.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { UnderglowWidget } = require('./underglowwidget');
const { Helper } = require('./helper');

const EVERY_MS = 2000;
const DISK_EVERY_MS = 60 * 1000;

class SystemMonitor extends UnderglowWidget {
  constructor(underglow) {
    super(underglow, { part: 'system', title: 'System', size: { width: 340, height: 300 }, defaultPlace: [0.8, 0.22] });
    this.helper = new Helper('stats', path.join(underglow.src, 'helpers', 'underglow-stats.ps1'), ['-Parent', String(process.pid)]);
    this.helper.on('line', (line) => { if ('gpu' in line) { this.gpu = line.gpu; this.net = { down: line.down, up: line.up }; } });
    this.helper.on('ended', () => { if (this.running && this.wantsHelper()) setTimeout(() => this.running && this.wantsHelper() && this.helper.start(), 5000); });
    this.gpu = null;
    this.net = null;
    this.disks = [];
    this.cpu = null;
    this.ticks = null;
  }

  /** The helper reads the graphics card and the network: not needed with both hidden. */
  wantsHelper() { const s = this.settings(); return s.gpu !== false || s.network !== false; }

  changed() {
    if (this.wantsHelper()) this.helper.start(); else { this.helper.stop(); this.gpu = null; this.net = null; }
    this.publish();
  }

  start() {
    this.ticks = cpuTicks();
    this.readDisks();
    if (this.wantsHelper()) this.helper.start();
    this.loop = setInterval(() => this.sample(), EVERY_MS);
    this.diskLoop = setInterval(() => this.readDisks(), DISK_EVERY_MS);
  }

  stop() {
    clearInterval(this.loop);
    clearInterval(this.diskLoop);
    this.helper.stop();
    this.gpu = null;
    this.net = null;
  }

  sample() {
    if (this.underglow.away) return;
    const ticks = cpuTicks();
    const busy = ticks.busy - this.ticks.busy;
    const all = ticks.all - this.ticks.all;
    this.ticks = ticks;
    this.cpu = all > 0 ? Math.round((busy / all) * 1000) / 10 : null;
    this.publish();
  }

  /** The fixed drives Windows has letters for, C: first. */
  readDisks() {
    const disks = [];
    for (const letter of 'CDEFGHIJ') {
      try {
        const stat = fs.statfsSync(`${letter}:\\`);
        const total = stat.blocks * stat.bsize;
        if (total > 4e9) disks.push({ name: `${letter}:`, free: stat.bavail * stat.bsize, total });
      } catch { /* no such drive */ }
    }
    this.disks = disks;
  }

  data() {
    const s = this.settings();
    return {
      show: { cpu: s.cpu !== false, memory: s.memory !== false, gpu: s.gpu !== false, network: s.network !== false, disk: s.disk !== false },
      cpu: this.cpu,
      cores: os.cpus().length,
      memory: { used: os.totalmem() - os.freemem(), total: os.totalmem() },
      gpu: this.gpu,
      net: this.net,
      disks: this.disks,
      at: Date.now(),
    };
  }
}

function cpuTicks() {
  let busy = 0, all = 0;
  for (const { times } of os.cpus()) {
    const total = times.user + times.nice + times.sys + times.idle + times.irq;
    all += total;
    busy += total - times.idle;
  }
  return { busy, all };
}

module.exports = { SystemMonitor };
