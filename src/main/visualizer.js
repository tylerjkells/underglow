// The visualizer strip (widgets/visualizer.html): the music's loudness and beat, drawn as it plays. The page hears
// the audio meter itself (light/audio.js sends it to every page), so this side only places the window and keeps its
// settings; nothing is drawn while nothing plays, or while the widget is out of sight.
const { UnderglowWidget } = require('./underglowwidget');

const LOOKS = [['ribbon', 'Ribbon'], ['bars', 'Bars'], ['line', 'Line']];

class Visualizer extends UnderglowWidget {
  constructor(underglow) {
    super(underglow, { part: 'visualizer', title: 'Visualizer', size: { width: 520, height: 130 }, defaultPlace: [0.68, 0.66] });
  }

  menuItems() {
    const look = this.settings().look || 'ribbon';
    return LOOKS.map(([id, label]) => ({
      label, type: 'radio', checked: look === id, click: () => this.underglow.settings.set({ visualizer: { look: id } }),
    }));
  }
}

module.exports = { Visualizer, LOOKS };
