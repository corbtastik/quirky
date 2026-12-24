/**
 * Texas Scoreboard - the old Arlington Stadium board, live.
 *
 * Drives _includes/demo/texas-scoreboard.njk. A bulb message board (a canvas
 * of lamps lit from a 5x7 font) scrolls a cheer between plays and flashes the
 * call on each one. A small simulation plays the game on from the drawing at
 * the top of the post - A's at Rangers, bottom of the 8th, tied 4-4, B. Bell
 * up with a full count and one out - pitch by pitch, and starts over when it
 * ends.
 *
 * It pauses itself when the board is off screen or the tab is hidden, and it
 * waits for a click when the reader asks for reduced motion.
 */
(function () {
    'use strict';

    // ------------------------------------------------------------------
    // The bulb font: 5 columns by 7 rows, one string of bits per row.
    // ------------------------------------------------------------------
    var FONT_SRC = {
        'A': '01110 10001 10001 11111 10001 10001 10001',
        'B': '11110 10001 10001 11110 10001 10001 11110',
        'C': '01110 10001 10000 10000 10000 10001 01110',
        'D': '11110 10001 10001 10001 10001 10001 11110',
        'E': '11111 10000 10000 11110 10000 10000 11111',
        'F': '11111 10000 10000 11110 10000 10000 10000',
        'G': '01110 10001 10000 10111 10001 10001 01111',
        'H': '10001 10001 10001 11111 10001 10001 10001',
        'I': '01110 00100 00100 00100 00100 00100 01110',
        'J': '00111 00010 00010 00010 00010 10010 01100',
        'K': '10001 10010 10100 11000 10100 10010 10001',
        'L': '10000 10000 10000 10000 10000 10000 11111',
        'M': '10001 11011 10101 10101 10001 10001 10001',
        'N': '10001 10001 11001 10101 10011 10001 10001',
        'O': '01110 10001 10001 10001 10001 10001 01110',
        'P': '11110 10001 10001 11110 10000 10000 10000',
        'Q': '01110 10001 10001 10001 10101 10010 01101',
        'R': '11110 10001 10001 11110 10100 10010 10001',
        'S': '01111 10000 10000 01110 00001 00001 11110',
        'T': '11111 00100 00100 00100 00100 00100 00100',
        'U': '10001 10001 10001 10001 10001 10001 01110',
        'V': '10001 10001 10001 10001 10001 01010 00100',
        'W': '10001 10001 10001 10101 10101 10101 01010',
        'X': '10001 10001 01010 00100 01010 10001 10001',
        'Y': '10001 10001 01010 00100 00100 00100 00100',
        'Z': '11111 00001 00010 00100 01000 10000 11111',
        '0': '01110 10001 10011 10101 11001 10001 01110',
        '1': '00100 01100 00100 00100 00100 00100 01110',
        '2': '01110 10001 00001 00010 00100 01000 11111',
        '3': '11111 00010 00100 00010 00001 10001 01110',
        '4': '00010 00110 01010 10010 11111 00010 00010',
        '5': '11111 10000 11110 00001 00001 10001 01110',
        '6': '00110 01000 10000 11110 10001 10001 01110',
        '7': '11111 00001 00010 00100 01000 01000 01000',
        '8': '01110 10001 10001 01110 10001 10001 01110',
        '9': '01110 10001 10001 01111 00001 00010 01100',
        ' ': '00000 00000 00000 00000 00000 00000 00000',
        '!': '00100 00100 00100 00100 00100 00000 00100',
        "'": '00100 00100 01000 00000 00000 00000 00000',
        '-': '00000 00000 00000 11111 00000 00000 00000',
        '.': '00000 00000 00000 00000 00000 01100 01100',
        ',': '00000 00000 00000 00000 01100 00100 01000',
        ':': '00000 01100 01100 00000 01100 01100 00000',
        '*': '00100 10101 01110 11111 01110 10101 00100'
    };
    var FONT = {};
    Object.keys(FONT_SRC).forEach(function (ch) {
        FONT[ch] = FONT_SRC[ch].split(' ');
    });

    var COLS = 72;
    var ROWS = 9;          // a lamp of margin above and below the 7-row font
    var CHAR_W = 6;        // 5 columns of lamps and 1 of space

    /** The columns of lamps for a line of text, each column 7 bits tall. */
    function textColumns(text) {
        var cols = [];
        text.toUpperCase().split('').forEach(function (ch) {
            var glyph = FONT[ch] || FONT[' '];
            for (var c = 0; c < 5; c++) {
                var col = [];
                for (var r = 0; r < 7; r++) col.push(glyph[r][c] === '1');
                cols.push(col);
            }
            cols.push([false, false, false, false, false, false, false]);
        });
        return cols;
    }

    // ------------------------------------------------------------------
    // The game, from the drawing.
    // ------------------------------------------------------------------
    var RANGERS = [
        { pos: 'CF', no: 5 }, { pos: 'DH', no: 17 }, { pos: '3B', no: 25, name: 'B. BELL' },
        { pos: 'RF', no: 15 }, { pos: '1B', no: 9 }, { pos: 'LF', no: 32 },
        { pos: 'C', no: 43 }, { pos: '2B', no: 3 }, { pos: 'SS', no: 19 }
    ];

    function freshGame() {
        return {
            inning: 8, half: 'bottom', outs: 1, balls: 3, strikes: 2,
            bases: [false, false, false],
            runs: { away: [0, 0, 2, 0, 1, 1, 0, 0], home: [0, 0, 0, 0, 0, 0, 0, 4] },
            hits: { away: 8, home: 6 },
            errors: { away: 2, home: 1 },
            batter: { away: 3, home: 2 },
            minutes: 18 * 60 + 15,
            pitches: 0,
            over: false
        };
    }

    function total(list) {
        return list.reduce(function (a, b) { return a + b; }, 0);
    }

    /**
     * The card under its own rules: a pitch is a ball, a strike, a foul or a
     * ball in play, and a ball in play is mostly outs with the odd hit.
     */
    function pitch(g) {
        var bat = g.half === 'top' ? 'away' : 'home';
        var field = bat === 'away' ? 'home' : 'away';
        var r = Math.random();
        g.pitches++;
        if (g.pitches % 3 === 0) g.minutes++;

        if (r < 0.37) {
            g.balls++;
            if (g.balls < 4) return { text: 'BALL', quiet: true };
            reach(g, bat, 0, true);
            return { text: 'BALL FOUR', say: 'Ball four. Walk.' };
        }
        if (r < 0.62) {
            g.strikes++;
            if (g.strikes < 3) return { text: 'STRIKE', quiet: true };
            return out(g, 'STRIKE THREE', 'Strike three.');
        }
        if (r < 0.80) {
            if (g.strikes < 2) g.strikes++;
            return { text: 'FOUL BALL', quiet: true };
        }

        var p = Math.random();
        if (p < 0.03) {
            g.errors[field]++;
            reach(g, bat, 1, false);
            return { text: 'SAFE ON ERROR', say: 'Safe on an error.' };
        }
        if (p < 0.66) return out(g, p < 0.4 ? 'GROUND OUT' : 'FLY OUT', 'Out.');
        g.hits[bat]++;
        if (p < 0.86) return hit(g, bat, 1, 'SINGLE!');
        if (p < 0.94) return hit(g, bat, 2, 'DOUBLE!');
        if (p < 0.955) return hit(g, bat, 3, 'TRIPLE!');
        return hit(g, bat, 4, 'HOME RUN!');
    }

    function hit(g, bat, bases, text) {
        var scored = reach(g, bat, bases, false);
        var call = text.replace('!', '').toLowerCase();
        var say = call.charAt(0).toUpperCase() + call.slice(1) + (scored ? ', ' + scored + (scored === 1 ? ' run scores.' : ' runs score.') : '.');
        return { text: text, big: bases === 4, scored: scored, say: say };
    }

    /**
     * Put the batter on base: a walk forces runners along, a hit moves every
     * runner as many bases as the batter (and a runner on second scores on a
     * single). Returns the runs that scored.
     */
    function reach(g, bat, bases, walk) {
        var scored = 0;
        var b = g.bases;
        if (walk) {
            if (b[0] && b[1] && b[2]) scored++;
            if (b[0] && b[1]) b[2] = true;
            if (b[0]) b[1] = true;
            b[0] = true;
        } else {
            var step = Math.max(bases, 1);
            var moved = [false, false, false];
            for (var i = 2; i >= 0; i--) {
                if (!b[i]) continue;
                var to = i + step + (bases === 1 && i === 1 ? 1 : 0);
                if (to >= 3) scored++; else moved[to] = true;
            }
            if (bases >= 4) scored++; else moved[step - 1] = true;
            g.bases = moved;
        }
        addRuns(g, bat, scored);
        nextBatter(g, bat);
        return scored;
    }

    function out(g, text, say) {
        g.outs++;
        nextBatter(g, g.half === 'top' ? 'away' : 'home');
        if (g.outs === 3) return { text: text, say: say + ' Side retired.', sideRetired: true };
        return { text: text, say: say };
    }

    function addRuns(g, bat, n) {
        var list = g.runs[bat];
        list[g.inning - 1] = (list[g.inning - 1] || 0) + n;
    }

    function nextBatter(g, bat) {
        g.batter[bat] = (g.batter[bat] + 1) % 9;
        g.balls = 0;
        g.strikes = 0;
    }

    /** After a play: walk-off, change sides, or the final out. */
    function settle(g) {
        var away = total(g.runs.away), home = total(g.runs.home);
        if (g.half === 'bottom' && g.inning >= 9 && home > away) {
            g.over = true;
            return 'walkoff';
        }
        if (g.outs < 3) return null;

        g.outs = 0;
        g.bases = [false, false, false];
        if (g.half === 'top') {
            if (g.inning >= 9 && home > away) {
                g.over = true;
                g.runs.home[g.inning - 1] = 'X';
                return 'final';
            }
            g.half = 'bottom';
            g.runs.home[g.inning - 1] = g.runs.home[g.inning - 1] || 0;
            return 'change';
        }
        if (g.inning >= 9 && away !== home) {
            g.over = true;
            return 'final';
        }
        g.half = 'top';
        g.inning++;
        g.runs.away[g.inning - 1] = 0;
        return 'change';
    }

    // ------------------------------------------------------------------
    // The board.
    // ------------------------------------------------------------------
    function Board(root) {
        this.root = root;
        this.canvas = root.querySelector('.txsb-matrix');
        this.ctx = this.canvas.getContext('2d');
        this.lamps = [];
        this.message = null;       // { cols, until, blink } while a call shows
        this.marquee = textColumns("LET'S GO RANGERS * WELCOME TO ARLINGTON STADIUM * ");
        this.offset = 0;
        this.sprites = null;
        this.resize();
    }

    Board.prototype.resize = function () {
        var dpr = window.devicePixelRatio || 1;
        var w = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
        var pitchPx = w / COLS;
        this.canvas.width = w;
        this.canvas.height = Math.round(pitchPx * ROWS);
        this.pitchPx = pitchPx;
        this.sprites = { on: lamp(pitchPx, true), off: lamp(pitchPx, false) };
    };

    /** One lamp, drawn once and stamped everywhere it is needed. */
    function lamp(size, lit) {
        var c = document.createElement('canvas');
        c.width = c.height = Math.ceil(size);
        var x = c.getContext('2d');
        var r = size * 0.36;
        var g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
        if (lit) {
            g.addColorStop(0, '#FFF6C8');
            g.addColorStop(0.45, '#FFD54A');
            g.addColorStop(0.7, 'rgba(255, 190, 40, 0.35)');
            g.addColorStop(1, 'rgba(255, 190, 40, 0)');
            x.fillStyle = g;
            x.fillRect(0, 0, size, size);
        } else {
            x.fillStyle = '#34363F';
            x.beginPath();
            x.arc(size / 2, size / 2, r, 0, Math.PI * 2);
            x.fill();
        }
        return c;
    }

    /** Lamps to light this frame: a call if one is showing, else the marquee. */
    Board.prototype.frame = function (now) {
        var lit = [];
        var m = this.message;
        if (m && now < m.until) {
            var dark = m.blink && Math.floor(now / 220) % 2 === 1;
            var start = Math.floor((COLS - m.cols.length) / 2);
            if (!dark) {
                for (var c = 0; c < m.cols.length; c++) lit.push([start + c, m.cols[c]]);
            }
            if (m.sparkle) {
                for (var s = 0; s < 14; s++) {
                    var col = [false, false, false, false, false, false, false];
                    col[Math.floor(Math.random() * 7)] = true;
                    lit.push([Math.floor(Math.random() * COLS), col]);
                }
            }
        } else {
            this.message = null;
            var len = this.marquee.length;
            for (var i = 0; i < COLS; i++) {
                lit.push([i, this.marquee[(i + this.offset) % len]]);
            }
        }
        this.draw(lit);
    };

    Board.prototype.draw = function (lit) {
        var ctx = this.ctx, p = this.pitchPx, on = this.sprites.on, off = this.sprites.off;
        var grid = [];
        for (var r = 0; r < ROWS; r++) grid.push(new Array(COLS).fill(false));
        lit.forEach(function (entry) {
            var x = entry[0];
            if (x < 0 || x >= COLS) return;
            for (var r = 0; r < 7; r++) if (entry[1][r]) grid[r + 1][x] = true;
        });
        ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        for (var y = 0; y < ROWS; y++) {
            for (var x = 0; x < COLS; x++) {
                ctx.drawImage(grid[y][x] ? on : off, x * p, y * p);
            }
        }
    };

    Board.prototype.say = function (text, ms, opts) {
        opts = opts || {};
        this.message = {
            cols: textColumns(text).slice(0, COLS),
            until: performance.now() + ms,
            blink: Boolean(opts.blink),
            sparkle: Boolean(opts.sparkle)
        };
    };

    // ------------------------------------------------------------------
    // Wiring.
    // ------------------------------------------------------------------
    function init(root) {
        var board = new Board(root);
        var game = freshGame();
        var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        var running = !reduced;
        var onScreen = true;
        var tabShown = !document.hidden;
        var nextPitch = performance.now() + 2500;
        var lastStep = 0;
        var restartAt = 0;

        var el = {
            clock: root.querySelector('[data-txsb-clock]'),
            linescore: root.querySelector('[data-txsb-linescore]'),
            lineup: root.querySelector('[data-txsb-lineup]'),
            inning: root.querySelector('[data-txsb-inning]'),
            batter: root.querySelector('[data-txsb-batter]'),
            balls: root.querySelector('[data-txsb-balls]'),
            strikes: root.querySelector('[data-txsb-strikes]'),
            outs: root.querySelector('[data-txsb-outs]'),
            bases: root.querySelectorAll('[data-txsb-base]'),
            toggle: root.querySelector('[data-txsb-toggle]'),
            reset: root.querySelector('[data-txsb-reset]'),
            status: root.querySelector('[data-txsb-status]')
        };

        function render() {
            var h = Math.floor(game.minutes / 60) % 12 || 12;
            var m = game.minutes % 60;
            el.clock.textContent = (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;

            var innings = Math.max(9, game.runs.away.length, game.runs.home.length);
            var first = innings - 9;
            var head = '<tr><th class="txsb-team"></th>';
            for (var i = first; i < innings; i++) head += '<th>' + (i + 1) + '</th>';
            head += '<th class="txsb-rhe">R</th><th class="txsb-rhe">H</th><th class="txsb-rhe">E</th></tr>';
            function row(side, label) {
                var html = '<tr><td class="txsb-team">' + label + '</td>';
                for (var i = first; i < innings; i++) {
                    var v = game.runs[side][i];
                    var now = !game.over && i === game.inning - 1 &&
                        (game.half === 'top' ? side === 'away' : side === 'home');
                    html += '<td' + (now ? ' class="txsb-now"' : '') + '>' + (v === undefined ? '' : v) + '</td>';
                }
                var runs = game.runs[side].filter(function (v) { return v !== 'X'; });
                return html + '<td class="txsb-rhe">' + total(runs) + '</td><td class="txsb-rhe">' +
                    game.hits[side] + '</td><td class="txsb-rhe">' + game.errors[side] + '</td></tr>';
            }
            el.linescore.innerHTML = '<table>' + head + row('away', 'ATHLETICS') + row('home', 'RANGERS') + '</table>';

            var up = game.half === 'bottom' ? game.batter.home : -1;
            el.lineup.innerHTML = RANGERS.map(function (p, n) {
                return '<text class="txsb-t txsb-t-line' + (n === up ? ' is-up' : '') + '" x="' + (n === up ? 142 : 158) +
                    '" y="' + (72 + n * 22) + '">' + (n === up ? '&#9656;' : '') + p.pos + '-' + p.no + '</text>';
            }).join('');

            el.inning.textContent = (game.half === 'top' ? 'T ' : 'B ') + game.inning;
            if (game.half === 'bottom') {
                var b = RANGERS[game.batter.home];
                el.batter.textContent = b.name || ('NO. ' + b.no);
            } else {
                el.batter.textContent = "A'S NO. " + (game.batter.away + 1);
            }
            el.balls.textContent = game.balls;
            el.strikes.textContent = game.strikes;
            el.outs.textContent = game.outs;
            el.bases.forEach(function (base) {
                base.classList.toggle('is-on', game.bases[Number(base.dataset.txsbBase) - 1]);
            });
            el.toggle.textContent = running ? 'Pause' : 'Play';
        }

        function announce(text) {
            el.status.textContent = text;
        }

        function step() {
            var call = pitch(game);
            var after = settle(game);
            if (call.big) board.say(call.text, 3200, { blink: true, sparkle: true });
            else if (!call.quiet) board.say(call.text, 1900);
            else board.say(call.text, 1300);
            if (call.say) announce(call.say);

            if (after === 'change') {
                setTimeout(function () {
                    board.say(game.half === 'top' ? "TOP " + game.inning : "BOTTOM " + game.inning, 1700);
                }, 2000);
            } else if (after === 'walkoff' || after === 'final') {
                var away = total(game.runs.away.filter(Number.isFinite));
                var home = total(game.runs.home.filter(Number.isFinite));
                var won = home > away;
                setTimeout(function () {
                    board.say(won ? 'RANGERS WIN!' : "FINAL A'S " + away + ' TEX ' + home, 6000,
                        { blink: won, sparkle: won });
                }, call.big ? 3300 : 2000);
                announce('Final: Athletics ' + away + ', Rangers ' + home + '.');
                restartAt = performance.now() + 11000;
            }
            render();
        }

        function loop(now) {
            if (!onScreen || !tabShown) {
                requestAnimationFrame(loop);
                return;
            }
            if (running) {
                if (now - lastStep > 75) {
                    board.offset = (board.offset + 1) % board.marquee.length;
                    lastStep = now;
                }
                if (game.over) {
                    if (restartAt && now > restartAt) {
                        game = freshGame();
                        restartAt = 0;
                        nextPitch = now + 2500;
                        board.say("PLAY BALL!", 2000);
                        announce('New game: bottom of the 8th, tied 4-4.');
                        render();
                    }
                } else if (now > nextPitch && !board.message) {
                    step();
                    nextPitch = now + 2300;
                }
            }
            board.frame(now);
            requestAnimationFrame(loop);
        }

        el.toggle.addEventListener('click', function () {
            running = !running;
            // The reduced-motion board holds a cheer until the reader presses Play.
            if (running && board.message && board.message.until === Infinity) board.message = null;
            nextPitch = performance.now() + 800;
            render();
        });
        el.reset.addEventListener('click', function () {
            game = freshGame();
            restartAt = 0;
            nextPitch = performance.now() + 2000;
            board.say('PLAY BALL!', 1800);
            announce('New game: bottom of the 8th, tied 4-4.');
            render();
        });

        if ('IntersectionObserver' in window) {
            new IntersectionObserver(function (entries) {
                onScreen = entries[0].isIntersecting;
            }).observe(root);
        }
        document.addEventListener('visibilitychange', function () {
            tabShown = !document.hidden;
        });

        var resizeTimer;
        window.addEventListener('resize', function () {
            clearTimeout(resizeTimer);
            resizeTimer = setTimeout(function () { board.resize(); }, 150);
        });

        if (reduced) board.say("LET'S GO RANGERS", Infinity);
        render();
        requestAnimationFrame(loop);
    }

    function start() {
        document.querySelectorAll('[data-txsb]').forEach(init);
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
})();
