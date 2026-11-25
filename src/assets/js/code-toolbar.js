/**
 * The toolbar above every code block: a label, download, copy, line numbers,
 * full screen and collapse.
 *
 * Built here rather than in the template because the markdown pipeline emits a
 * bare block. The language comes off the `language-*` class the highlighter
 * already sets, so a fenced block gets a toolbar without the author asking.
 *
 * Where a post used the {% code %} shortcode, its label is taken and the
 * shortcode's own header removed. That keeps the hand-written labels - "Prep
 * over SSH" reads better than "Bash" - while every other block still gets one.
 */
(function() {
    'use strict';

    // Download needs a file extension, and the language name is not always it.
    var EXT = {
        javascript: 'js', js: 'js', typescript: 'ts', ts: 'ts', python: 'py',
        bash: 'sh', shell: 'sh', sh: 'sh', zsh: 'sh', console: 'sh',
        yaml: 'yml', yml: 'yml', markdown: 'md', json: 'json', html: 'html',
        css: 'css', scss: 'scss', sql: 'sql', go: 'go', java: 'java',
        kotlin: 'kt', c: 'c', cpp: 'cpp', dart: 'dart', ruby: 'rb', rust: 'rs',
        text: 'txt', plaintext: 'txt'
    };

    // Capitalising the class name gives "Javascript" and "Sql". These are the
    // ones worth spelling properly; anything else falls back to a capital.
    var NAME = {
        javascript: 'JavaScript', js: 'JavaScript', typescript: 'TypeScript',
        json: 'JSON', html: 'HTML', css: 'CSS', scss: 'SCSS', sql: 'SQL',
        yaml: 'YAML', yml: 'YAML', cpp: 'C++', c: 'C', php: 'PHP',
        bash: 'Bash', sh: 'Shell', shell: 'Shell', go: 'Go', ruby: 'Ruby',
        rust: 'Rust', kotlin: 'Kotlin', java: 'Java', python: 'Python',
        markdown: 'Markdown', text: 'Text', plaintext: 'Text'
    };

    var ICON = {
        download: 'download', copy: 'content_copy', done: 'check',
        collapse: 'expand_less', expand: 'expand_more',
        full: 'fullscreen', exitFull: 'fullscreen_exit',
        numbers: 'format_list_numbered'
    };

    // settings.yml decides where every block starts; the toolbar overrides it
    // for one block. Off unless the site says otherwise.
    function numbersDefault() {
        return !!(window.QuirkyConfig && window.QuirkyConfig.lineNumbers);
    }

    /**
     * The gutter is a <pre> of its own, as a sibling of the code's <pre>.
     *
     * That is the whole trick for alignment: both pick up the same font-size
     * from the base stylesheet and the same half-em top and bottom padding
     * from .highlight > pre, so line N sits at the same height in each
     * without a single number being copied between them.
     *
     * It sits outside the element that scrolls, so the numbers stay put while
     * a long line slides past - and because `white-space: pre` means lines
     * never wrap, the two can never drift.
     */
    function buildGutter(block) {
        var code = block.querySelector('code');
        var lines = (code ? code.textContent : '').replace(/\n$/, '').split('\n').length;
        var gutter = document.createElement('pre');
        gutter.className = 'code-gutter';
        gutter.setAttribute('aria-hidden', 'true');   // decoration, not content
        var out = [];
        for (var i = 1; i <= lines; i++) out.push(i);
        gutter.textContent = out.join('\n');
        return gutter;
    }

    // ------------------------------------------------------------------
    // Full screen
    //
    // One block holds the window at a time, so the open one is tracked here
    // rather than hunted for in the DOM on every keystroke. It also means a
    // second block cannot open behind the first.
    //
    // This fills the browser window, not the screen - a fixed overlay rather
    // than the Fullscreen API. It keeps the page's theme and scrollbars, has
    // no permission or gesture rules, and works on iOS Safari, which refuses
    // the real API for anything that is not a video.
    // ------------------------------------------------------------------
    var open = null;   // { wrapper, button, wasCollapsed, setCollapsed }

    function markFull(button, on) {
        button.firstChild.textContent = on ? ICON.exitFull : ICON.full;
        button.title = on ? 'Exit full screen' : 'Full screen';
        button.setAttribute('aria-label', button.title);
        button.setAttribute('aria-pressed', on ? 'true' : 'false');
    }

    function exitFull(restoreFocus) {
        if (!open) return;
        var was = open;
        open = null;
        was.wrapper.classList.remove('is-fullscreen');
        was.wrapper.removeAttribute('tabindex');
        was.wrapper.removeAttribute('role');
        was.wrapper.removeAttribute('aria-label');
        document.documentElement.classList.remove('has-code-fullscreen');
        // Put the block back the way it was found, collapsed or not.
        if (was.wasCollapsed) was.setCollapsed(true);
        markFull(was.button, false);
        if (restoreFocus !== false) was.button.focus();
    }

    function enterFull(entry) {
        exitFull(false);
        entry.wasCollapsed = entry.wrapper.classList.contains('is-collapsed');
        // A collapsed block full screen would be a window of header, so it
        // opens on the way in and re-collapses on the way out.
        if (entry.wasCollapsed) entry.setCollapsed(false);
        entry.wrapper.classList.add('is-fullscreen');
        entry.wrapper.setAttribute('role', 'dialog');
        entry.wrapper.setAttribute('aria-label', 'Code, full screen');
        entry.wrapper.setAttribute('tabindex', '-1');
        document.documentElement.classList.add('has-code-fullscreen');
        open = entry;
        markFull(entry.button, true);
        // Focus the panel so the arrow keys scroll the code and Escape has
        // somewhere to land.
        entry.wrapper.focus();
    }

    document.addEventListener('keydown', function(e) {
        if (e.key === 'Escape' && open) { e.preventDefault(); exitFull(); }
    });

    function iconSpan(name) {
        var s = document.createElement('span');
        s.className = 'material-icons md-18';
        s.setAttribute('aria-hidden', 'true');
        s.textContent = name;
        return s;
    }

    function makeButton(title, name) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'code-action';
        b.title = title;
        b.setAttribute('aria-label', title);
        b.appendChild(iconSpan(name));
        return b;
    }

    function languageOf(block) {
        var m = /(?:^|\s)language-([\w+#-]+)/.exec(block.className || '');
        return m ? m[1] : '';
    }

    /** The block's text, without the trailing blank line the markup carries. */
    function textOf(block) {
        return block.innerText.replace(/\s+$/, '') + '\n';
    }

    function decorate(block) {
        if (block.closest('.code-wrapper')) return;   // already done

        var lang = languageOf(block);
        var label = '';

        var prev = block.previousElementSibling;
        if (prev && prev.classList.contains('quirky-code-header')) {
            var span = prev.querySelector('.code-label');
            label = span ? span.textContent.trim() : '';
            prev.parentNode.removeChild(prev);
        }
        if (!label) {
            label = NAME[lang] ||
                    (lang ? lang.charAt(0).toUpperCase() + lang.slice(1) : 'Code');
        }

        var wrapper = document.createElement('div');
        wrapper.className = 'code-wrapper';

        var header = document.createElement('div');
        header.className = 'code-header';

        var name = document.createElement('span');
        name.className = 'code-lang';
        name.textContent = label;

        var actions = document.createElement('div');
        actions.className = 'code-actions';

        var download = makeButton('Download', ICON.download);
        download.addEventListener('click', function() {
            var blob = new Blob([textOf(block)], { type: 'text/plain' });
            var url = URL.createObjectURL(blob);
            var a = document.createElement('a');
            a.href = url;
            a.download = 'snippet.' + (EXT[lang] || lang || 'txt');
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
        });

        var copy = makeButton('Copy', ICON.copy);
        copy.addEventListener('click', function() {
            var mark = copy.firstChild;
            function flash(icon, cls) {
                mark.textContent = icon;
                copy.classList.add(cls);
                setTimeout(function() {
                    mark.textContent = ICON.copy;
                    copy.classList.remove(cls);
                }, 1600);
            }
            if (!navigator.clipboard) { flash('close', 'is-failed'); return; }
            navigator.clipboard.writeText(textOf(block)).then(
                function() { flash(ICON.done, 'is-done'); },
                function() { flash('close', 'is-failed'); });
        });

        var toggle = makeButton('Collapse', ICON.collapse);
        toggle.setAttribute('aria-expanded', 'true');

        // Pulled out of the click handler so full screen can drive it too -
        // the two states have to agree, and only one of them should know how
        // to write it.
        function setCollapsed(collapsed) {
            // The block is hidden by a class on the wrapper rather than an
            // inline style, so the rule stays in the stylesheet.
            wrapper.classList.toggle('is-collapsed', collapsed);
            toggle.firstChild.textContent = collapsed ? ICON.expand : ICON.collapse;
            toggle.title = collapsed ? 'Expand' : 'Collapse';
            toggle.setAttribute('aria-label', toggle.title);
            toggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
        }
        toggle.addEventListener('click', function() {
            setCollapsed(!wrapper.classList.contains('is-collapsed'));
        });

        var numbers = makeButton('Line numbers', ICON.numbers);
        function setNumbers(on) {
            if (on && !wrapper.querySelector('.code-gutter')) {
                var highlight = block.querySelector('.highlight') || block;
                highlight.insertBefore(buildGutter(block), highlight.firstChild);
            }
            wrapper.classList.toggle('is-numbered', on);
            numbers.setAttribute('aria-pressed', on ? 'true' : 'false');
            numbers.title = on ? 'Hide line numbers' : 'Line numbers';
            numbers.setAttribute('aria-label', numbers.title);
        }
        numbers.addEventListener('click', function() {
            setNumbers(!wrapper.classList.contains('is-numbered'));
        });

        var full = makeButton('Full screen', ICON.full);
        full.setAttribute('aria-pressed', 'false');
        full.addEventListener('click', function() {
            if (open && open.wrapper === wrapper) exitFull();
            else enterFull({ wrapper: wrapper, button: full, setCollapsed: setCollapsed });
        });

        actions.appendChild(download);
        actions.appendChild(copy);
        actions.appendChild(numbers);
        actions.appendChild(full);
        actions.appendChild(toggle);
        header.appendChild(name);
        header.appendChild(actions);

        block.parentNode.insertBefore(wrapper, block);
        wrapper.appendChild(header);
        wrapper.appendChild(block);

        // Last, so the gutter is built against markup that is already in place.
        setNumbers(numbersDefault());
    }

    QuirkyUtils.domReady(function() {
        document.querySelectorAll('.highlighter-rouge').forEach(decorate);
    });
})();
