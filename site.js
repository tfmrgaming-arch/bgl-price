const $ = id => document.getElementById(id);
const HOUR = 36e5, DAY = 864e5;
const HOURLY_BELOW = 10 * DAY, DOTS_BELOW = 70;

let chart, daily = [], hourly = [], data = null, view = { min: null, max: null };

async function load() {
  const res = await fetch('data.json?t=' + Date.now(), { cache: 'no-store' });
  data = await res.json();
  daily = data.daily.map(([d, med, p25, p75, n]) => ({ d, x: Date.parse(d + 'T12:00:00Z'), med, p25, p75, n }));
  hourly = (data.hourly || []).map(([x, med, lo, hi, n]) => ({ x, med, lo, hi, n }));
  render();
}

const isHourly = () => view.min != null && view.max - view.min < HOURLY_BELOW && hourly.some(r => r.x >= view.min && r.x <= view.max);
const fullRange = () => ({ min: (daily[0] ? daily[0].x : Date.now() - 30 * DAY) - DAY, max: Math.max(Date.now(), data.updated) + 6 * HOUR });
const visibleCount = () => { const s = isHourly() ? hourly : daily; return view.min == null ? s.length : s.filter(r => r.x >= view.min && r.x <= view.max).length; };

function datasets() {
  const src = isHourly() ? hourly : daily;
  const band = $('showBand').checked && !isHourly(), dots = visibleCount() < DOTS_BELOW;
  return [
    { label: 'p75', data: band ? src.filter(r => r.p75 != null).map(r => ({ x: r.x, y: r.p75 })) : [], borderWidth: 0, pointRadius: 0, fill: false },
    { label: '25–75% range', data: band ? src.filter(r => r.p25 != null).map(r => ({ x: r.x, y: r.p25 })) : [], borderWidth: 0, pointRadius: 0, fill: '-1', backgroundColor: 'rgba(56,189,248,0.15)' },
    { label: isHourly() ? 'Hourly median buy price' : 'Daily median buy price', data: src.map(r => ({ x: r.x, y: r.med, r })),
      borderColor: '#38bdf8', backgroundColor: '#38bdf8', borderWidth: dots ? 2 : 1.5, pointRadius: dots ? 2.5 : 0,
      pointHoverRadius: 5, pointHitRadius: 8, tension: 0.2, spanGaps: isHourly() ? 2 * DAY : 5 * DAY }
  ];
}

function refreshChart() {
  chart.data.datasets = datasets();
  chart.update('none');
  $('viewInfo').textContent = isHourly() ? 'Showing hourly prices' : 'Showing daily prices · zoom in under 10 days for hourly';
}

function onViewChange({ chart: c }) {
  const x = c.scales.x, fr = fullRange();
  view = (x.min <= fr.min + HOUR && x.max >= fr.max - HOUR) ? { min: null, max: null } : { min: x.min, max: x.max };
  refreshChart();
}

function render() {
  const fr = fullRange();
  if (!chart) {
    chart = new Chart($('chart'), {
      type: 'line', data: { datasets: datasets() },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false, parsing: false, normalized: true,
        interaction: { mode: 'nearest', axis: 'x', intersect: false },
        scales: {
          x: { type: 'time', min: fr.min, max: fr.max, grid: { color: '#1e2b3b' }, ticks: { color: '#8ea0b4', maxRotation: 0, autoSkipPadding: 18 } },
          y: { grid: { color: '#1e2b3b' }, ticks: { color: '#8ea0b4', callback: v => '$' + Number(v).toFixed(2) } }
        },
        plugins: {
          legend: { labels: { color: '#c7d2de', filter: i => i.text !== 'p75' } },
          tooltip: {
            filter: i => i.datasetIndex === 2,
            callbacks: {
              title: items => { const t = items[0].parsed.x; return isHourly()
                ? new Date(t - HOUR / 2).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
                : new Date(t).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }); },
              label: c => `Buy: $${c.parsed.y.toFixed(2)}`,
              afterLabel: c => { const r = c.raw.r; return (r.lo != null ? `Range $${r.lo.toFixed(2)}–$${r.hi.toFixed(2)} · ` : '') + (r.n ? `${r.n} posts` : ''); }
            }
          },
          zoom: {
            limits: { x: { min: fr.min, max: fr.max, minRange: 3 * HOUR } },
            pan: { enabled: true, mode: 'x', onPanComplete: onViewChange },
            zoom: { wheel: { enabled: true }, pinch: { enabled: true }, mode: 'x',
                    drag: { enabled: true, modifierKey: 'shift', backgroundColor: 'rgba(56,189,248,0.15)' },
                    onZoomComplete: c => { markRange(null); onViewChange(c); } }
          }
        }
      }
    });
  } else {
    chart.options.scales.x.min = view.min ?? fr.min; chart.options.scales.x.max = view.max ?? fr.max;
    Object.assign(chart.options.plugins.zoom.limits.x, { min: fr.min, max: fr.max });
  }
  refreshChart();
  stats();
}

function pct(a, b) { const p = (a / b - 1) * 100; return [(p >= 0 ? '+' : '') + p.toFixed(1) + '%', p >= 0 ? 'big up' : 'big down']; }

function stats() {
  const ago = Date.now() - data.updated;
  $('updated').innerHTML = '<span class="live"></span>Updated ' + (ago < 90e3 ? 'just now' : ago < 2 * HOUR ? Math.round(ago / 60e3) + ' min ago' : new Date(data.updated).toLocaleString());
  $('updated').classList.toggle('stale', ago > 6 * HOUR);

  const L = data.latest ? { x: data.latest.t, ...data.latest } : daily[daily.length - 1];
  if (!L) return;
  $('sNow').textContent = '$' + L.med.toFixed(2);
  $('sNowDate').textContent = L.lo != null
    ? `$${L.lo.toFixed(2)}–$${L.hi.toFixed(2)} · ${new Date(L.x).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`
    : new Date(L.x).toLocaleDateString();
  const before = (ms, list) => { let b = null; for (const r of list) if (r.x <= L.x - ms + HOUR) b = r; return b; };
  for (const [id, ms] of [['s24', DAY], ['s7', 7 * DAY], ['s30', 30 * DAY]]) {
    const b = (ms === DAY && before(ms, hourly)) || before(ms, daily);
    const [t, c] = b ? pct(L.med, b.med) : ['–', 'big'];
    $(id).textContent = t; $(id).className = c;
  }
  const hi = daily.reduce((a, b) => (b.med > a.med ? b : a));
  $('sHigh').textContent = '$' + hi.med.toFixed(2); $('sHighDate').textContent = new Date(hi.x).toLocaleDateString();
}

function markRange(btn) { document.querySelectorAll('#ranges button').forEach(b => b.classList.toggle('on', b === btn)); }
$('ranges').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || !chart) return;
  const ms = +b.dataset.ms, fr = fullRange();
  view = ms ? { min: Math.max(fr.min, fr.max - ms), max: fr.max } : { min: null, max: null };
  chart.options.scales.x.min = view.min ?? fr.min; chart.options.scales.x.max = view.max ?? fr.max;
  refreshChart(); markRange(b);
});
$('resetZoom').onclick = () => $('ranges').querySelector('[data-ms="0"]').click();
$('showBand').onchange = () => chart && refreshChart();
$('csv').onclick = e => {
  e.preventDefault();
  const rows = [['date', 'median_buy_usd', 'p25', 'p75', 'posts']].concat(data.daily.map(r => r.map(v => v ?? '')));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([rows.map(r => r.join(',')).join('\n')], { type: 'text/csv' }));
  a.download = 'bgl-buy-price.csv'; a.click();
};

load().catch(e => { $('updated').textContent = 'Could not load data: ' + e.message; });
setInterval(() => load().catch(() => {}), 5 * 60e3);   // pick up new prices every 5 minutes
