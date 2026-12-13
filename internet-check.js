(function () {
    "use strict";

    var POLL_MS = 15000;      // re-check every 15 seconds
    var MAX_CHECKS = 5;       // how many results the history keeps
    var TIMEOUT_MS = 8000;    // give up on a single check after 8 seconds
    var PROBE_URL = "https://www.gstatic.com/generate_204";
    var SVG_NS = "http://www.w3.org/2000/svg";

    var el = {
        card: document.getElementById("status-card"),
        title: document.getElementById("status-title"),
        note: document.getElementById("status-note"),
        latency: document.getElementById("latency"),
        lastCheck: document.getElementById("last-check"),
        history: document.getElementById("history"),
        offlineCard: document.getElementById("offline-card"),
        reload: document.getElementById("reload"),
        chart: document.getElementById("chart"),
        chartBars: document.getElementById("chart-bars"),
        chartLabels: document.getElementById("chart-labels"),
        chartEmpty: document.getElementById("chart-empty"),
        trendFoot: document.getElementById("trend-foot")
    };

    var checks = [];        
    var busy = false;
    var poller = null;

    /* ---------- measuring ---------- */

    function probe(url, options) {
        var started = performance.now();
        var controller = new AbortController();
        var timer = setTimeout(function () { controller.abort(); }, TIMEOUT_MS);
        var settings = Object.assign({ cache: "no-store", signal: controller.signal }, options || {});

        return fetch(url, settings).then(function (response) {
            clearTimeout(timer);
            return Math.round(performance.now() - started);
        }).catch(function () {
            clearTimeout(timer);
            return null;
        });
    }

    function measure() {

        if (navigator.onLine === false) {
            return Promise.resolve(null);
        }

        var stamp = "?t=" + Date.now();

    
        return probe(PROBE_URL + stamp, { mode: "no-cors" }).then(function (ms) {
            if (ms !== null) {
                return ms;
            }
           
            return probe(window.location.pathname + stamp, {});
        });
    }

    /* ---------- checking ---------- */

    function check() {
        if (busy) {
            return;
        }
        busy = true;

        if (checks.length === 0) {
            paint("checking", null, null);
        }

        measure().then(function (ms) {
            busy = false;
            var online = ms !== null;

            checks.unshift({ online: online, ms: ms, at: new Date() });
            if (checks.length > MAX_CHECKS) {
                checks.length = MAX_CHECKS;
            }

            paint(online ? "online" : "offline", ms, checks[0].at);
            renderHistory();
            renderChart();
        });
    }

    function timeLabel(date) {
        return date.toLocaleTimeString([], {
            hour: "numeric",
            minute: "2-digit",
            second: "2-digit"
        });
    }

 

    function paint(state, ms, at) {
        el.card.dataset.state = state;

        if (state === "online") {
            el.title.textContent = "Online";
            el.note.textContent = "Connected. The network is answering.";
            el.latency.textContent = ms + " ms";
        } else if (state === "offline") {
            el.title.textContent = "Offline";
            el.note.textContent = "No answer from the network.";
            el.latency.textContent = "n/a";
        } else {
            el.title.textContent = "Checking";
            el.note.textContent = "Testing the connection.";
            el.latency.textContent = "n/a";
        }

        el.lastCheck.textContent = at ? timeLabel(at) : "n/a";
        el.offlineCard.hidden = state !== "offline";
    }

    function renderHistory() {
        if (checks.length === 0) {
            return;
        }

        var frag = document.createDocumentFragment();

        checks.forEach(function (entry, index) {
            var row = document.createElement("li");
            row.className = "row" + (index === 0 ? " row--latest" : "");

            var dot = document.createElement("span");
            dot.className = "row-dot " + (entry.online ? "is-online" : "is-offline");

            var label = document.createElement("span");
            label.className = "row-label";
            label.textContent = entry.online ? "Online" : "Offline";

            var value = document.createElement("span");
            value.className = "row-ms";
            value.textContent = entry.online && entry.ms !== null ? entry.ms + " ms" : "n/a";

            var time = document.createElement("span");
            time.className = "row-time";
            time.textContent = timeLabel(entry.at);

            row.appendChild(dot);
            row.appendChild(label);
            row.appendChild(value);
            row.appendChild(time);
            frag.appendChild(row);
        });

        el.history.replaceChildren(frag);
    }

    function renderChart() {
        var timed = checks
            .slice()
            .reverse()
            .filter(function (entry) { return entry.online && typeof entry.ms === "number"; });

        if (timed.length < 2) {
            showChart(false);
            el.chartEmpty.textContent = checks.length === 0
                ? "Waiting for the first check."
                : "One check so far. The trend appears after the next one.";
            el.trendFoot.textContent = "";
            return;
        }

        showChart(true);

        var width = el.chart.clientWidth;
        var height = el.chart.clientHeight;
        if (!width || !height) {
            return;
        }

        el.chart.setAttribute("viewBox", "0 0 " + width + " " + height);

        var padTop = 18;
        var padBottom = 2;
        var ceiling = niceCeiling(Math.max.apply(null, timed.map(function (entry) {
            return entry.ms;
        })));
        var slot = width / timed.length;
        var barWidth = Math.min(72, slot * 0.55);
        var usable = height - padTop - padBottom;

        el.chartBars.replaceChildren();
        el.chartLabels.replaceChildren();

        timed.forEach(function (entry, index) {
            var barHeight = Math.max(4, (entry.ms / ceiling) * usable);
            var x = slot * index + (slot - barWidth) / 2;
            var y = height - padBottom - barHeight;
            var latest = index === timed.length - 1;

            var track = document.createElementNS(SVG_NS, "rect");
            track.setAttribute("x", x.toFixed(1));
            track.setAttribute("y", padTop.toFixed(1));
            track.setAttribute("width", barWidth.toFixed(1));
            track.setAttribute("height", usable.toFixed(1));
            track.setAttribute("rx", "6");
            track.setAttribute("class", "chart-track");
            el.chartBars.appendChild(track);

            var bar = document.createElementNS(SVG_NS, "rect");
            bar.setAttribute("x", x.toFixed(1));
            bar.setAttribute("y", y.toFixed(1));
            bar.setAttribute("width", barWidth.toFixed(1));
            bar.setAttribute("height", barHeight.toFixed(1));
            bar.setAttribute("rx", String(Math.min(6, barHeight / 2).toFixed(1)));
            bar.setAttribute("class", "chart-bar" + (latest ? " chart-bar--last" : ""));
            el.chartBars.appendChild(bar);

            var label = document.createElementNS(SVG_NS, "text");
            label.setAttribute("x", (x + barWidth / 2).toFixed(1));
            label.setAttribute("y", (padTop - 6).toFixed(1));
            label.setAttribute("text-anchor", "middle");
            label.setAttribute("class", "chart-label" + (latest ? " chart-label--last" : ""));
            label.textContent = String(entry.ms);
            el.chartLabels.appendChild(label);
        });

        var values = timed.map(function (entry) { return entry.ms; });
        var min = Math.min.apply(null, values);
        var max = Math.max.apply(null, values);
        var total = values.reduce(function (sum, value) { return sum + value; }, 0);

        el.trendFoot.textContent =
            "min " + min + " ms \u00b7 avg " + Math.round(total / values.length) +
            " ms \u00b7 max " + max + " ms" +
            (checks[0] && !checks[0].online ? " \u00b7 paused" : "");
    }

    function niceCeiling(value) {
        var steps = [10, 15, 20, 25, 30, 40, 50, 60, 75, 90, 110, 130, 150, 180,
            220, 260, 300, 350, 420, 500, 600, 700, 900, 1200, 1500, 2000, 3000, 5000];
        for (var i = 0; i < steps.length; i++) {
            if (value * 1.06 <= steps[i]) {
                return steps[i];
            }
        }
        return value * 1.2;
    }

    function showChart(visible) {
        el.chart.classList.toggle("is-hidden", !visible);
        el.chartEmpty.classList.toggle("is-hidden", visible);
    }


    function start() {
        check();
        poller = setInterval(check, POLL_MS);

        window.addEventListener("online", check);
        window.addEventListener("offline", check);

        document.addEventListener("visibilitychange", function () {
            if (!document.hidden) {
                check();
            }
        });

        var resizeTimer = null;
        window.addEventListener("resize", function () {
            clearTimeout(resizeTimer);
            resizeTimer = setTimeout(renderChart, 150);
        });

        if (el.reload) {
            el.reload.addEventListener("click", function () {
                window.location.reload();
            });
        }
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", start);
    } else {
        start();
    }
}());
