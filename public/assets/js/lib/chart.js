// Area chart of live speed samples drawn into an existing SVG.
const WIDTH = 300;
const HEIGHT = 66;

export class LiveChart {
    constructor({ line, area }) {
        this.line = line;
        this.area = area;
        this.reset(15);
    }

    reset(durationSeconds) {
        this.durationSeconds = durationSeconds;
        this.samples = [{ elapsedSeconds: 0, mbps: 0 }];
        this.line.setAttribute('d', '');
        this.area.setAttribute('d', '');
    }

    push(sample) {
        this.samples.push(sample);
        this.draw();
    }

    draw() {
        const max = Math.max(10, ...this.samples.map(sample => sample.mbps)) * 1.12;
        const points = this.samples.map(({ elapsedSeconds, mbps }) => [
            Math.min(WIDTH, elapsedSeconds / this.durationSeconds * WIDTH),
            HEIGHT - Math.min(HEIGHT, mbps / max * HEIGHT)
        ]);
        const path = points
            .map(([x, y], index) => `${index === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`)
            .join(' ');
        const lastX = points[points.length - 1][0];
        this.line.setAttribute('d', path);
        this.area.setAttribute('d', `${path} L${lastX.toFixed(1)} ${HEIGHT} L0 ${HEIGHT} Z`);
    }
}
