// Monta o livro: le o conteudo (content/textos.json + content/obras.json), preenche os textos, gera as paginas
// das obras, sumario, cabecalho/folio, inicia o StPageFlip e liga a navegacao (botoes, teclado, link #id).
// Com ?preview dentro de iframe (o /editar.html), recebe o rascunho por postMessage em vez de ler os arquivos
// e devolve quais paginas estouraram de texto.

(async function () {
    // Const
    const PAGE_W = 460;                 //proporcao base da pagina (~A5); o tamanho real vem do fitStage
    const PAGE_H = 650;
    const RATIO = PAGE_W / PAGE_H;
    const MIN_PAGE_W = 280;             //se duas paginas nao cabem com isso cada, vira pagina unica
    const MAX_PAGE_W = 600;
    const STAGE_PAD_X = 32;
    const STAGE_PAD_X_NARROW = 10;      //celular: cada px de largura vira tamanho de letra
    const NARROW_W = 560;
    const CHROME_H = 150;               //altura reservada pros controles + respiro
    const OWNER = 'Leonan Paulino';
    const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const TOUCH = window.matchMedia('(pointer: coarse)').matches;     //celular/tablet: vira por swipe, nao pelo arrasto do StPageFlip
    const SWIPE_MIN = 40;               //px na horizontal pra contar como swipe (e mais horizontal que vertical)
    const PREVIEW = new URLSearchParams(location.search).has('preview') && window.parent !== window;

    // Components
    const stage = document.getElementById('bookStage');
    const bookEl = document.getElementById('book');
    const pageInfo = document.querySelector('[data-page-info]');
    const btnPrev = document.querySelector('[data-nav="prev"]');
    const btnNext = document.querySelector('[data-nav="next"]');

    //aux vars
    let pages = [];
    let pageFlip = null;

    let content;
    try {
        content = PREVIEW ? await waitDraft() : await loadContent();
    } catch (err) {
        console.error(err);
        pageInfo.textContent = 'Não foi possível carregar o conteúdo.';
        return;
    }

    fillTexts(content.textos);
    buildContacts(content.textos.contato || {});
    buildObras(content.obras);
    pages = Array.from(bookEl.querySelectorAll(':scope > .page'));
    decoratePages();
    buildToc(content.obras);
    buildBarcode();

    //fitStage ANTES do PageFlip: o listener de resize dele le a largura do #bookStage, entao o nosso
    //precisa rodar primeiro (listeners disparam na ordem de registro)
    fitStage();
    window.addEventListener('resize', fitStage);

    initFlip();
    bindNavigation();
    if (PREVIEW) reportOverflow();

    // Content

    //no-cache = revalida com o servidor; o GitHub Pages segura cache de 10 min e o Leonan quer ver o que publicou
    async function loadContent() {
        const get = path => fetch(path, { cache: 'no-cache' }).then(r => {
            if (!r.ok) throw new Error(`${path}: ${r.status}`);
            return r.json();
        });
        const [textos, obras] = await Promise.all([get('content/textos.json'), get('content/obras.json')]);
        return { textos, obras: obras.obras || [] };
    }

    //preview: avisa o editor que carregou e espera o rascunho
    function waitDraft() {
        return new Promise(resolve => {
            window.addEventListener('message', function onMessage(e) {
                if (e.origin !== location.origin || !e.data || e.data.type !== 'draft') return;
                window.removeEventListener('message', onMessage);
                resolve(e.data.content);
            });
            window.parent.postMessage({ type: 'preview-ready' }, location.origin);
        });
    }

    //data-text = texto curto, data-paras = paragrafos, data-list = itens, data-meta = rotulo|valor, data-src = imagem.
    //Campo vazio esconde o elemento (ex.: sem citacao, some o bloco todo)
    function fillTexts(textos) {
        const read = path => path.split('.').reduce((obj, key) => (obj == null ? undefined : obj[key]), textos);

        bookEl.querySelectorAll('[data-text]').forEach(node => {
            const value = read(node.dataset.text);
            node.innerHTML = fmt(value);
            node.hidden = !value;
        });
        bookEl.querySelectorAll('[data-paras]').forEach(node => {
            node.innerHTML = paras(read(node.dataset.paras));
        });
        bookEl.querySelectorAll('[data-list]').forEach(node => {
            const items = (read(node.dataset.list) || []).filter(Boolean);
            node.innerHTML = items.map(item => `<li>${fmt(item)}</li>`).join('');
            node.hidden = !items.length;
        });
        bookEl.querySelectorAll('[data-meta]').forEach(node => {
            const rows = (read(node.dataset.meta) || []).filter(row => row.rotulo || row.valor);
            node.innerHTML = rows.map(row => `<div><dt>${fmt(row.rotulo)}</dt><dd>${fmt(row.valor)}</dd></div>`).join('');
            node.hidden = !rows.length;
        });
        bookEl.querySelectorAll('[data-src]').forEach(node => {
            node.src = read(node.dataset.src) || '';
        });
    }

    function buildContacts(contato) {
        const holder = bookEl.querySelector('[data-contacts]');
        const sign = holder.querySelector('.pen-note');
        const digits = (contato.whatsapp || '').replace(/\D/g, '');
        //slug do LinkedIn sem o numero do fim (leonan-gabriel-158279286 -> leonan-gabriel)
        const linkedinSlug = (contato.linkedin || '').replace(/\/+$/, '').split('/').pop().replace(/-\d+$/, '');

        const links = [
            contato.email && { label: 'E-mail', value: contato.email, href: 'mailto:' + contato.email },
            digits && { label: 'WhatsApp', value: 'Mandar mensagem', href: 'https://wa.me/' + digits, external: true },
            contato.linkedin && { label: 'LinkedIn', value: linkedinSlug || 'Ver perfil', href: contato.linkedin, external: true },
        ].filter(Boolean);

        links.forEach(link => {
            const a = el('a', 'contact');
            a.href = link.href;
            if (link.external) {
                a.target = '_blank';
                a.rel = 'noopener';
            }
            a.innerHTML = `<span class="contact__label">${esc(link.label)}</span><span class="contact__value">${esc(link.value)}</span>`;
            holder.insertBefore(a, sign);
        });
    }

    // Build

    function buildObras(obras) {
        const anchor = bookEl.querySelector('[data-obras-end]');
        const shelf = bookEl.querySelector('[data-shelf]');
        const total = obras.length;
        let insertAfter = anchor;

        obras.forEach((obra, i) => {
            const n = i + 1;

            //left: capa
            const coverPage = el('section', 'page page--obra-cover');
            coverPage.dataset.id = 'obra/' + obra.id;
            coverPage.dataset.chapter = 'Obras';
            coverPage.dataset.title = obra.titulo;
            coverPage.innerHTML = `
                <div class="page__body obra-cover">
                    <p class="obra-cover__genre">${fmt([obra.genero, obra.editora].filter(Boolean).join(' · '))}</p>
                    <div class="book-cover"><img src="${esc(obra.capa)}" alt="Capa de ${esc(obra.titulo)}" decoding="async"></div>
                    <p class="obra-cover__count">Obra ${n} de ${total}</p>
                </div>`;

            //right: ficha
            const papel = (obra.papel || []).filter(Boolean);
            const expediente = (obra.expediente || []).filter(row => row.funcao || row.nomes);
            const infoPage = el('section', 'page');
            infoPage.dataset.chapter = 'Obras';
            infoPage.dataset.title = obra.titulo;
            infoPage.innerHTML = `
                <div class="page__body obra">
                    <p class="obra__kicker">Obra ${n}</p>
                    <h2 class="obra__title">${fmt(obra.titulo)}</h2>
                    ${obra.subtitulo ? `<p class="obra__subtitle">${fmt(obra.subtitulo)}</p>` : ''}
                    <dl class="meta">
                        ${obra.autor ? `<div><dt>Autor</dt><dd>${fmt(obra.autor)}</dd></div>` : ''}
                        ${obra.edicao ? `<div><dt>Edição</dt><dd>${fmt(obra.edicao)}</dd></div>` : ''}
                    </dl>
                    ${papel.length ? `<h3 class="obra__label">Meu papel</h3>
                    <ul class="checklist checklist--obra">${papel.map(p => `<li>${fmt(p)}</li>`).join('')}</ul>` : ''}
                    ${obra.nota ? `<p class="obra__note">${fmt(obra.nota)}</p>` : ''}
                    ${expediente.length ? `<div class="expediente">
                        <h3 class="obra__label">Expediente</h3>
                        ${expediente.map(row => `<p><b>${fmt(row.funcao)}</b> ${circleOwner(fmt(row.nomes))}</p>`).join('')}
                    </div>` : ''}
                </div>`;

            insertAfter.after(coverPage, infoPage);
            insertAfter = infoPage;

            //estante na abertura do capitulo
            const item = el('button', 'shelf__item');
            item.type = 'button';
            item.dataset.goto = 'obra/' + obra.id;
            item.innerHTML = `<img src="${esc(obra.capa)}" alt=""><span>${fmt(obra.titulo)}</span>`;
            shelf.appendChild(item);
        });

        //estante cresce em colunas/fileiras conforme o catalogo; o tamanho da capa sai disso no pages.css
        const cols = total <= 4 ? 2 : total <= 9 ? 3 : 4;
        shelf.dataset.cols = cols;
        shelf.style.setProperty('--cols', cols);
        shelf.style.setProperty('--rows', Math.max(1, Math.ceil(total / cols)));

        //numeros da abertura do capitulo, contados do catalogo pra nunca ficarem desatualizados
        const count = key => new Set(obras.map(o => o[key]).filter(Boolean)).size;
        const stats = [
            [total, 'obra', 'obras'],
            [count('autor'), 'autor', 'autores'],
            [count('editora'), 'editora', 'editoras'],
        ];
        bookEl.querySelector('[data-obras-stats]').innerHTML = stats.map(([n, one, many]) =>
            `<div class="stat"><span class="stat__num">${n}</span><span class="stat__label">${n === 1 ? one : many}</span></div>`).join('');
    }

    //circula o nome do Leonan no expediente com a "caneta" (svg desenhado quando a pagina aparece)
    function circleOwner(html) {
        return html.replace(OWNER, `<span class="circled">${OWNER}<svg class="circled__mark" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"><path pathLength="100" d="M10 24 C4 10 38 2 68 5 C94 8 100 26 80 33 C58 40 18 39 7 29 C2 23 9 14 24 10"/></svg></span>`);
    }

    //classe de lado, cabecalho corrente e folio, como num livro impresso
    function decoratePages() {
        pages.forEach((page, i) => {
            //com capa avulsa, indice impar fica na esquerda da pagina dupla
            page.classList.add(i % 2 === 1 ? 'page--left' : 'page--right');
            page.dataset.index = i;
            if (page.hasAttribute('data-plain')) return;

            const head = el('div', 'page__head');
            head.textContent = i % 2 === 1 ? OWNER : (page.dataset.chapter || '');
            const folio = el('div', 'page__folio');
            folio.textContent = i;
            page.append(head, folio);
        });

        document.querySelectorAll('[data-page-count]').forEach(n => n.textContent = pages.length);
    }

    function buildToc(obras) {
        const toc = bookEl.querySelector('[data-toc]');
        const entries = [
            { id: 'sobre', num: '1', label: 'Sobre' },
            { id: 'trajetoria', num: '2', label: 'Trajetória' },
            { id: 'obras', num: '3', label: 'Obras' },
            ...obras.map(o => ({ id: 'obra/' + o.id, label: o.titulo, sub: true })),
            { id: 'contato', num: '4', label: 'Contato' },
        ];

        entries.forEach(entry => {
            const li = el('li', 'toc__item' + (entry.sub ? ' toc__item--sub' : ''));
            li.innerHTML = `
                <button type="button" data-goto="${esc(entry.id)}">
                    <span class="toc__num">${entry.num || ''}</span>
                    <span class="toc__label">${fmt(entry.label)}</span>
                    <span class="toc__dots"></span>
                    <span class="toc__page">${indexOfId(entry.id)}</span>
                </button>`;
            toc.appendChild(li);
        });
    }

    //codigo de barras decorativo da contracapa (nao e ISBN, so textura)
    function buildBarcode() {
        const holder = bookEl.querySelector('[data-barcode]');
        const widths = [2, 1, 1, 3, 1, 2, 1, 1, 2, 3, 1, 1, 2, 1, 3, 1, 2, 2, 1, 1, 3, 1, 2, 1, 1, 2, 1, 3, 1, 1, 2];
        let x = 0;
        const bars = widths.map((w, i) => {
            const rect = i % 2 === 0 ? `<rect x="${x}" y="0" width="${w}" height="30"/>` : '';
            x += w;
            return rect;
        }).join('');
        holder.innerHTML = `<svg viewBox="0 0 ${x} 30" preserveAspectRatio="none">${bars}</svg><span>leonan paulino · 2026</span>`;
    }

    // Layout

    //decide a largura do palco: pagina dupla se couber com MIN_PAGE_W cada, senao pagina unica.
    //A altura sai da proporcao (o StPageFlip usa padding-bottom no wrapper), entao limitamos pela largura.
    function fitStage() {
        const padX = window.innerWidth < NARROW_W ? STAGE_PAD_X_NARROW : STAGE_PAD_X;
        const availW = window.innerWidth - padX * 2;
        const availH = window.innerHeight - CHROME_H;

        let width = Math.min(availW, availH * RATIO * 2, MAX_PAGE_W * 2);
        if (width < MIN_PAGE_W * 2) width = Math.min(availW, availH * RATIO, MAX_PAGE_W);

        stage.style.width = Math.floor(width) + 'px';
    }

    //mede cada pagina num clone fora da tela, no tamanho base; como tudo e em cqi, se cabe num tamanho cabe em todos
    function findOverflow() {
        const probe = el('div', '');
        probe.style.cssText = 'position:fixed;left:-10000px;top:0;visibility:hidden;pointer-events:none';
        document.body.appendChild(probe);

        const result = [];
        pages.forEach((page, i) => {
            const clone = page.cloneNode(true);
            clone.removeAttribute('style');
            clone.style.cssText = `position:absolute;display:block;width:${PAGE_W}px;height:${PAGE_H}px`;
            probe.appendChild(clone);
            const body = clone.querySelector('.page__body');
            if (body && body.scrollHeight > body.clientHeight + 1) result.push(i);
        });
        probe.remove();
        return result;
    }

    // Preview

    async function reportOverflow() {
        await document.fonts.ready;
        const overflow = findOverflow();
        overflow.forEach(i => pages[i].classList.add('is-overflow'));
        window.parent.postMessage({
            type: 'overflow',
            pages: overflow.map(i => ({
                index: i,
                label: [pages[i].dataset.chapter, pages[i].dataset.title].filter(Boolean).join(' · ') || 'Página ' + i,
            })),
        }, location.origin);
    }

    // Flip

    function initFlip() {
        pageFlip = new St.PageFlip(bookEl, {
            width: PAGE_W,
            height: PAGE_H,
            size: 'stretch',
            minWidth: MIN_PAGE_W,
            maxWidth: MAX_PAGE_W,
            minHeight: MIN_PAGE_W / RATIO,
            maxHeight: MAX_PAGE_W / RATIO,
            showCover: true,
            usePortrait: true,
            drawShadow: true,
            maxShadowOpacity: 0.35,
            flippingTime: REDUCED_MOTION ? 1 : 900,
            mobileScrollSupport: false,
            disableFlipByClick: true,   //clique so vira nos cantos; no meio da pagina e pra ler/clicar link
            useMouseEvents: !TOUCH,     //toque: o bindSwipe cuida; o arrasto da lib dobrava a pagina a partir do dedo
            startPage: indexOfId(currentHashId()) || 0,
        });

        //'init' precisa ser assinado antes do loadFromHTML
        pageFlip.on('init', e => {
            setOrientation(e.data.mode);
            onPageChanged();
            bookEl.classList.add('is-ready');
            //transicao do centralizar so depois da 1a posicao, senao o livro "desliza" ao carregar
            requestAnimationFrame(() => requestAnimationFrame(() => stage.classList.add('is-animated')));
        });
        pageFlip.on('flip', onPageChanged);
        pageFlip.on('changeOrientation', e => {
            setOrientation(e.data);
            onPageChanged();
        });
        //abrindo o livro fechado: centraliza ja durante a virada, nao depois.
        //So no 'flipping' (animacao andando); no 'user_fold' o usuario esta arrastando e o livro nao pode fugir do dedo
        pageFlip.on('changeState', e => {
            if (e.data === 'flipping' && stage.dataset.closed) stage.dataset.closed = '';
        });

        pageFlip.loadFromHTML(pages);
    }

    function setOrientation(mode) {
        bookEl.classList.toggle('is-portrait', mode === 'portrait');
    }

    //paginas visiveis agora: [capa] | [esq, dir] | [contracapa]; no retrato sempre uma so
    function visiblePages() {
        const i = pageFlip.getCurrentPageIndex();
        const last = pages.length - 1;
        if (pageFlip.getOrientation() === 'portrait' || i === 0 || i === last) return [i];

        const left = i % 2 === 1 ? i : i - 1;
        return left + 1 <= last ? [left, left + 1] : [left];
    }

    function onPageChanged() {
        const visible = visiblePages();
        const last = pages.length - 1;

        //anima a caneta so nas paginas que estao abertas
        pages.forEach((p, i) => p.classList.toggle('is-visible', visible.includes(i)));

        //livro fechado (so capa ou so contracapa) ocupa meio palco; desloca pra ficar no centro
        const landscape = pageFlip.getOrientation() === 'landscape';
        stage.dataset.closed = !landscape ? '' : visible[0] === 0 ? 'front' : visible[0] === last ? 'back' : '';

        btnPrev.disabled = visible[0] === 0;
        btnNext.disabled = visible[visible.length - 1] === last;
        pageInfo.textContent = pageLabel(visible);

        const id = idForIndex(visible[0]);
        if (id && id !== currentHashId()) history.replaceState(null, '', id === 'capa' ? location.pathname + location.search : '#' + id);
    }

    function pageLabel(visible) {
        const last = pages.length - 1;
        if (visible[0] === 0) return 'Capa';
        if (visible[0] === last) return 'Contracapa';

        //pagina sem numero (guarda, rosto) usa o data-label dela
        const nums = visible.filter(i => !pages[i].hasAttribute('data-plain'));
        if (!nums.length) return pages[visible[visible.length - 1]].dataset.label || '';

        const chapter = pages[visible[visible.length - 1]].dataset.chapter || '';
        return `${chapter ? chapter + ' · ' : ''}p. ${nums.join('–')}`;
    }

    // Navigation

    function bindNavigation() {
        //delegacao no document: o StPageFlip clona paginas durante a virada, listener direto se perderia
        document.addEventListener('click', e => {
            const go = e.target.closest('[data-goto]');
            if (go) {
                e.preventDefault();
                goTo(go.dataset.goto);
                return;
            }
            const nav = e.target.closest('[data-nav]');
            if (nav) nav.dataset.nav === 'next' ? next() : prev();
        });

        document.addEventListener('keydown', e => {
            if (e.altKey || e.ctrlKey || e.metaKey) return;
            switch (e.key) {
                case 'ArrowRight': case 'PageDown': next(); break;
                case 'ArrowLeft': case 'PageUp': prev(); break;
                case 'Home': flipTo(0); break;
                case 'End': flipTo(pages.length - 1); break;
                default: return;
            }
            e.preventDefault();
        });

        window.addEventListener('hashchange', () => goTo(currentHashId()));
        if (TOUCH) bindSwipe();
    }

    //toque: o gesto so decide a direcao (esquerda = proxima, direita = anterior) e a virada e a animada de sempre.
    //O arrasto do StPageFlip no retrato dobrava a pagina a partir do dedo e so voltava comecando na borda esquerda.
    //Listeners passivos: o toque em link/botao continua sendo clique normal.
    function bindSwipe() {
        let start = null;
        stage.addEventListener('touchstart', e => {
            start = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
        }, { passive: true });
        stage.addEventListener('touchend', e => {
            if (!start || !e.changedTouches.length) return;
            const dx = e.changedTouches[0].clientX - start.x;
            const dy = e.changedTouches[0].clientY - start.y;
            start = null;
            if (Math.abs(dx) < SWIPE_MIN || Math.abs(dx) < Math.abs(dy) * 1.2) return;
            dx < 0 ? next() : prev();
        }, { passive: true });
        stage.addEventListener('touchcancel', () => start = null);
    }

    function next() {
        REDUCED_MOTION ? pageFlip.turnToNextPage() : animated(() => pageFlip.flipNext('bottom'));
        if (REDUCED_MOTION) onPageChanged();
    }

    function prev() {
        REDUCED_MOTION ? pageFlip.turnToPrevPage() : animated(() => pageFlip.flipPrev('bottom'));
        if (REDUCED_MOTION) onPageChanged();
    }

    //O StPageFlip aplica o disableFlipByClick tambem nas viradas por codigo, e no retrato o ponto que o flipPrev
    //mira (x = 10px do livro) cai FORA da pagina: voltar (botao, teclado, sumario pra tras) nao fazia nada no celular.
    //Libera so durante a chamada; a checagem e sincrona, no comeco do flip, entao o clique no meio da pagina segue travado.
    function animated(fn) {
        const settings = pageFlip.getSettings();
        settings.disableFlipByClick = false;
        try {
            fn();
        } finally {
            settings.disableFlipByClick = true;
        }
    }

    function goTo(id) {
        const index = indexOfId(id);
        if (index !== null) flipTo(index);
    }

    function flipTo(index) {
        if (visiblePages().includes(index)) return;
        if (REDUCED_MOTION) {
            pageFlip.turnToPage(index);
            onPageChanged();
        } else {
            animated(() => pageFlip.flip(index, 'bottom'));
        }
    }

    // Helpers

    function indexOfId(id) {
        if (!id) return null;
        const i = pages.findIndex(p => p.dataset.id === id);
        return i < 0 ? null : i;
    }

    //id da secao que contem a pagina (volta ate achar a primeira com data-id)
    function idForIndex(index) {
        for (let i = index; i >= 0; i--) if (pages[i].dataset.id) return pages[i].dataset.id;
        return null;
    }

    function currentHashId() {
        return decodeURIComponent(location.hash.replace(/^#/, ''));
    }

    function el(tag, className) {
        const node = document.createElement(tag);
        node.className = className;
        return node;
    }

    function esc(value) {
        return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    //marcacao simples que o Leonan usa no editor:
    //  *texto*          -> italico
    //  [errado|certo]   -> correcao de caneta (risca e escreve por cima); uma letra so vira traco diagonal
    function fmt(value) {
        return esc(value)
            .replace(/\[([^|\]]+)\|([^\]]+)\]/g, (m, wrong, right) =>
                `<span class="pen-fix${wrong.length === 1 ? ' pen-fix--slash' : ''}"><del>${wrong}</del><ins>${right}</ins></span>`)
            .replace(/\*([^*]+)\*/g, '<em>$1</em>')
            .replace(/\n/g, '<br>');
    }

    //linha em branco separa paragrafos
    function paras(value) {
        return String(value ?? '').split(/\n\s*\n/).map(p => p.trim()).filter(Boolean).map(p => `<p>${fmt(p)}</p>`).join('');
    }
})();
