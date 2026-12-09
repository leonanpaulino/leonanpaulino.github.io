// Editor do portfolio (/editar.html). A senha abre a credencial criptografada (admin/credencial.json, gerada pelo
// tools/gerar_credencial.mjs) que guarda a chave do GitHub; com ela o editor le content/*.json do repositorio,
// edita textos e obras, pre-visualiza no proprio livro (iframe index.html?preview) e publica tudo num commit so.

(function () {
    // Const
    const CRED_URL = 'admin/credencial.json';
    const SESSION_KEY = 'leonan-editor';
    const TEXTOS_PATH = 'content/textos.json';
    const OBRAS_PATH = 'content/obras.json';
    const IMG_DIR = { capa: 'assets/img/capas/', foto: 'assets/img/' };
    const IMG_MAX = { capa: [1000, 1500], foto: [1400, 1400] };   //maior largura/altura; imagem menor nao e ampliada
    const IMG_SMALL = { capa: 600, foto: 700 };                     //largura abaixo disso ganha aviso de "pode ficar borrada"
    const JPEG_QUALITY = 0.86;
    const PREVIEW_TIMEOUT = 15000;
    const API = 'https://api.github.com';
    const COMMIT_MESSAGE = 'Editor: atualiza conteúdo do portfólio';

    //formularios dos textos, na ordem do livro; path relativo ao content/textos.json
    const TEXT_SECTIONS = [
        { id: 'capa', title: 'Capa', fields: [
            { path: 'capa.chamada', type: 'text', label: 'Linha de cima', hint: 'Letras pequenas, acima do nome.' },
            { path: 'capa.nome', type: 'textarea', rows: 2, label: 'Nome', hint: 'Cada linha aqui é uma linha na capa; *entre asteriscos* fica mais fino, em itálico. Curto: o nome sai bem grande.' },
            { path: 'capa.funcao', type: 'textarea', rows: 2, label: 'Profissão', hint: 'Cada linha aqui é uma linha na capa. [errado|certo] faz a correção de caneta vermelha.' },
            { path: 'capa.rodape', type: 'text', label: 'Rodapé', hint: 'Letras pequenas, no pé da capa.' },
        ] },
        { id: 'sobre', title: 'Sobre', fields: [
            { path: 'sobre.foto', type: 'image', kind: 'foto', label: 'Foto' },
            { path: 'sobre.legenda', type: 'textarea', rows: 2, label: 'Legenda da foto' },
            { path: 'sobre.destaque', type: 'textarea', rows: 3, label: 'Frase de destaque' },
            { path: 'sobre.texto', type: 'textarea', rows: 4, label: 'Texto' },
            { path: 'sobre.servicos', type: 'list', label: 'Serviços (com check vermelho)', add: 'Adicionar serviço' },
        ] },
        { id: 'trajetoria', title: 'Trajetória', fields: [
            { path: 'trajetoria.pesquisa', type: 'textarea', rows: 5, label: 'Pesquisa acadêmica' },
            { path: 'trajetoria.dados', type: 'pairs', keys: ['rotulo', 'valor'], placeholders: ['Rótulo', 'Valor'], label: 'Dados da pesquisa (pé da página)', add: 'Adicionar dado' },
            { path: 'trajetoria.editorial', type: 'textarea', rows: 4, label: 'Trajetória editorial' },
            { path: 'trajetoria.citacao', type: 'textarea', rows: 2, label: 'Citação', hint: 'Deixe vazio pra não ter citação.' },
        ] },
        { id: 'obras-abertura', title: 'Obras · abertura do capítulo', fields: [
            { path: 'obras.destaque', type: 'textarea', rows: 2, label: 'Frase de destaque' },
            { path: 'obras.texto', type: 'textarea', rows: 3, label: 'Texto' },
        ] },
        { id: 'lista-obras', type: 'obras' },
        { id: 'contato', title: 'Contato', fields: [
            { path: 'contato.destaque', type: 'textarea', rows: 2, label: 'Frase de destaque' },
            { path: 'contato.texto', type: 'textarea', rows: 3, label: 'Texto' },
            { path: 'contato.email', type: 'email', label: 'E-mail' },
            { path: 'contato.whatsapp', type: 'tel', label: 'WhatsApp', hint: 'Com DDI e DDD, ex.: 5517991936619. Vazio = sem WhatsApp.' },
            { path: 'contato.linkedin', type: 'url', label: 'LinkedIn (link do perfil)' },
            { path: 'contato.assinatura', type: 'text', label: 'Bilhete à mão no fim da página' },
        ] },
        { id: 'contracapa', title: 'Contracapa', fields: [
            { path: 'contracapa.texto', type: 'textarea', rows: 3, label: 'Texto da contracapa' },
        ] },
    ];

    const OBRA_FIELDS = [
        { key: 'titulo', type: 'text', label: 'Título' },
        { key: 'subtitulo', type: 'text', label: 'Subtítulo', hint: 'Opcional.' },
        { key: 'autor', type: 'text', label: 'Autor' },
        { key: 'editora', type: 'text', label: 'Editora' },
        { key: 'edicao', type: 'text', label: 'Edição', placeholder: '1ª edição, 2026' },
        { key: 'genero', type: 'text', label: 'Gênero', placeholder: 'Romance' },
        { key: 'capa', type: 'image', kind: 'capa', label: 'Capa', hint: 'De preferência com 900 px de largura ou mais.' },
        { key: 'papel', type: 'list', label: 'Meu papel', add: 'Adicionar função' },
        { key: 'expediente', type: 'pairs', keys: ['funcao', 'nomes'], placeholders: ['Função', 'Nomes'], label: 'Expediente', add: 'Adicionar linha', hint: 'Seu nome é circulado automaticamente.' },
        { key: 'nota', type: 'textarea', rows: 2, label: 'Sobre esta edição', hint: 'Opcional.' },
    ];

    // Components
    const loginView = document.querySelector('[data-view="login"]');
    const appView = document.querySelector('[data-view="app"]');
    const loginForm = document.querySelector('[data-login]');
    const loginError = document.querySelector('[data-login-error]');
    const editorEl = document.querySelector('[data-editor]');
    const statusEl = document.querySelector('[data-status]');
    const alertEl = document.querySelector('[data-alert]');
    const previewEl = document.querySelector('[data-preview]');
    const frame = document.querySelector('[data-frame]');

    //aux vars
    let cred = null;            // { token, owner, repo, branch }
    let state = null;           // { textos, obras }
    let loadedImages = [];      // imagens referenciadas no ultimo carregamento/publicacao (as que sairem sao apagadas)
    let imageCache = {};        // caminho -> dataURL das imagens publicadas agora (o site ainda nao atualizou)
    let imageNotes = {};        // path do campo -> aviso da imagem (ex.: pequena demais)
    let dirty = false;
    let busy = false;
    let openObra = -1;
    let previewResolve = null;

    boot();

    function boot() {
        loginForm.addEventListener('submit', onLogin);
        document.addEventListener('click', onClick);
        editorEl.addEventListener('input', onInput);
        editorEl.addEventListener('change', onChange);
        window.addEventListener('message', onFrameMessage);
        //girar o celular/redimensionar muda a quebra de linha; sem isso o textarea fica cortado
        let resizeTimer;
        window.addEventListener('resize', () => {
            clearTimeout(resizeTimer);
            resizeTimer = setTimeout(() => editorEl.querySelectorAll('textarea').forEach(autoGrow), 150);
        });
        window.addEventListener('beforeunload', e => {
            if (!dirty) return;
            e.preventDefault();
            e.returnValue = '';
        });

        //sessao da aba: recarregar a pagina nao pede a senha de novo (fechar a aba pede)
        const saved = sessionStorage.getItem(SESSION_KEY);
        if (saved) {
            cred = JSON.parse(saved);
            openEditor();
        }
    }

    // Login

    async function onLogin(e) {
        e.preventDefault();
        const button = loginForm.querySelector('button');
        loginError.hidden = true;
        button.disabled = true;
        button.textContent = 'Abrindo…';

        let encrypted = null;
        try {
            const res = await fetch(CRED_URL, { cache: 'no-cache' });
            if (res.ok) encrypted = await res.json();
        } catch (err) {
            encrypted = null;
        }

        if (!encrypted) {
            loginFail('O editor ainda não foi configurado (falta o arquivo admin/credencial.json).');
        } else {
            try {
                cred = await decrypt(encrypted, loginForm.senha.value);
            } catch (err) {
                cred = null;
                loginFail('Senha incorreta.');
            }
        }

        button.disabled = false;
        button.textContent = 'Entrar';
        if (!cred) return;

        sessionStorage.setItem(SESSION_KEY, JSON.stringify(cred));
        loginForm.reset();
        openEditor();
    }

    function loginFail(message) {
        loginError.textContent = message;
        loginError.hidden = false;
    }

    function logout() {
        if (dirty && !confirm('Sair sem publicar? As alterações não publicadas vão se perder.')) return;
        sessionStorage.removeItem(SESSION_KEY);
        dirty = false;
        location.reload();
    }

    //PBKDF2 (senha -> chave) + AES-GCM. Senha errada = o GCM falha na autenticacao e o decrypt lanca erro.
    //Mesmo formato do tools/gerar_credencial.mjs; mexeu aqui, mexer la.
    async function decrypt(encrypted, password) {
        const bytes = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
        //NFC: "é" pode chegar como 1 caractere ou como e + acento (depende do teclado/sistema); sem isso a senha certa falharia
        const baseKey = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
        const key = await crypto.subtle.deriveKey(
            { name: 'PBKDF2', salt: bytes(encrypted.salt), iterations: encrypted.iterations, hash: 'SHA-256' },
            baseKey,
            { name: 'AES-GCM', length: 256 },
            false,
            ['decrypt'],
        );
        const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(encrypted.iv) }, key, bytes(encrypted.data));
        return JSON.parse(new TextDecoder().decode(plain));
    }

    // Load

    async function openEditor() {
        loginView.hidden = true;
        appView.hidden = false;
        setStatus('Carregando o conteúdo…');

        try {
            const [textos, obras] = await Promise.all([readFile(TEXTOS_PATH), readFile(OBRAS_PATH)]);
            state = { textos: JSON.parse(textos), obras: JSON.parse(obras).obras || [] };
        } catch (err) {
            setStatus('');
            showAlert(err.message + (err.auth ? ' Peça pro David gerar uma chave nova.' : ''), 'error');
            if (err.auth) sessionStorage.removeItem(SESSION_KEY);
            return;
        }

        loadedImages = imagesOf(state);
        render();
        setStatus('Tudo publicado.');
    }

    // Render

    function render() {
        editorEl.innerHTML = TEXT_SECTIONS.map(renderSection).join('');
        editorEl.querySelectorAll('textarea').forEach(autoGrow);
    }

    //re-render mantendo a rolagem (mudanca de estrutura: adicionar/remover/reordenar)
    function rerender() {
        const y = window.scrollY;
        render();
        window.scrollTo(0, y);
    }

    function renderSection(section) {
        if (section.type === 'obras') return renderObras();
        return `
            <section class="ed-section" id="sec-${section.id}">
                <h2 class="ed-section__title">${section.title}</h2>
                ${section.fields.map(field => renderField(field, 'textos.' + field.path)).join('')}
            </section>`;
    }

    function renderObras() {
        return `
            <section class="ed-section" id="sec-lista-obras">
                <h2 class="ed-section__title">Obras <span class="ed-count">${state.obras.length}</span></h2>
                <p class="ed-section__hint">Cada obra vira uma página dupla no livro, nesta ordem.</p>
                <div class="ed-obras">${state.obras.map(renderObraCard).join('')}</div>
                <button class="ed-btn" type="button" data-act="obra-add">+ Nova obra</button>
            </section>`;
    }

    function renderObraCard(obra, i) {
        const open = i === openObra;
        const last = state.obras.length - 1;
        const thumb = obra.capa
            ? `<img class="ed-obra__thumb" src="${esc(imgSrc(obra.capa))}" alt="">`
            : '<div class="ed-obra__thumb ed-obra__thumb--empty"></div>';

        return `
            <article class="ed-obra${open ? ' is-open' : ''}" data-obra="${i}">
                <div class="ed-obra__head">
                    ${thumb}
                    <div class="ed-obra__info">
                        <strong data-obra-titulo="${i}">${esc(obra.titulo) || 'Sem título'}</strong>
                        <span data-obra-autor="${i}">${esc(obra.autor)}</span>
                    </div>
                    <div class="ed-obra__actions">
                        <button class="ed-icon" type="button" data-act="obra-up" data-index="${i}" aria-label="Subir" ${i === 0 ? 'disabled' : ''}>↑</button>
                        <button class="ed-icon" type="button" data-act="obra-down" data-index="${i}" aria-label="Descer" ${i === last ? 'disabled' : ''}>↓</button>
                        <button class="ed-btn ed-btn--small" type="button" data-act="obra-toggle" data-index="${i}">${open ? 'Fechar' : 'Editar'}</button>
                    </div>
                </div>
                ${open ? `
                <div class="ed-obra__form">
                    ${OBRA_FIELDS.map(field => renderField(field, `obras.${i}.${field.key}`)).join('')}
                    <button class="ed-btn ed-btn--danger" type="button" data-act="obra-remove" data-index="${i}">Remover esta obra</button>
                </div>` : ''}
            </article>`;
    }

    function renderField(field, path) {
        const value = getPath(path);
        const label = `<span class="ed-field__label">${field.label}</span>`;
        const hint = field.hint ? `<span class="ed-field__hint">${field.hint}</span>` : '';
        const placeholder = esc(field.placeholder || '');

        switch (field.type) {
            case 'textarea':
                return `<label class="ed-field">${label}<textarea data-path="${path}" rows="${field.rows || 3}" placeholder="${placeholder}">${esc(value)}</textarea>${hint}</label>`;

            case 'list':
                return `
                    <div class="ed-field">${label}
                        <div class="ed-rows">${(value || []).map((item, i) => `
                            <div class="ed-row">
                                <input type="text" data-path="${path}.${i}" value="${esc(item)}">
                                <button class="ed-icon" type="button" data-act="remove-item" data-path="${path}" data-index="${i}" aria-label="Remover">×</button>
                            </div>`).join('')}
                        </div>
                        <button class="ed-btn ed-btn--small" type="button" data-act="add-item" data-path="${path}" data-template='""'>+ ${field.add}</button>
                        ${hint}
                    </div>`;

            case 'pairs': {
                const [k1, k2] = field.keys;
                const template = esc(JSON.stringify({ [k1]: '', [k2]: '' }));
                return `
                    <div class="ed-field">${label}
                        <div class="ed-rows">${(value || []).map((row, i) => `
                            <div class="ed-row ed-row--pair">
                                <input type="text" data-path="${path}.${i}.${k1}" value="${esc(row[k1])}" placeholder="${esc(field.placeholders[0])}">
                                <input type="text" data-path="${path}.${i}.${k2}" value="${esc(row[k2])}" placeholder="${esc(field.placeholders[1])}">
                                <button class="ed-icon" type="button" data-act="remove-item" data-path="${path}" data-index="${i}" aria-label="Remover">×</button>
                            </div>`).join('')}
                        </div>
                        <button class="ed-btn ed-btn--small" type="button" data-act="add-item" data-path="${path}" data-template="${template}">+ ${field.add}</button>
                        ${hint}
                    </div>`;
            }

            case 'image': {
                const preview = value
                    ? `<img class="ed-image__thumb ed-image__thumb--${field.kind}" src="${esc(imgSrc(value))}" alt="">`
                    : '<div class="ed-image__empty">sem imagem</div>';
                const note = imageNotes[path] ? `<span class="ed-field__hint ed-field__hint--warn">${imageNotes[path]}</span>` : '';
                return `
                    <div class="ed-field">${label}
                        <div class="ed-image">
                            ${preview}
                            <label class="ed-btn ed-btn--small">${value ? 'Trocar imagem' : 'Escolher imagem'}<input type="file" accept="image/*" data-image="${path}" data-kind="${field.kind}" hidden></label>
                        </div>
                        ${note}${hint}
                    </div>`;
            }

            default:
                return `<label class="ed-field">${label}<input type="${field.type || 'text'}" data-path="${path}" value="${esc(value)}" placeholder="${placeholder}">${hint}</label>`;
        }
    }

    // Events

    function onInput(e) {
        const path = e.target.dataset.path;
        if (!path) return;
        setPath(path, e.target.value);
        markDirty();
        if (e.target.tagName === 'TEXTAREA') autoGrow(e.target);

        //titulo/autor da obra atualizam o cabecalho do cartao enquanto digita
        const match = path.match(/^obras\.(\d+)\.(titulo|autor)$/);
        if (match) {
            const node = editorEl.querySelector(`[data-obra-${match[2]}="${match[1]}"]`);
            if (node) node.textContent = e.target.value || (match[2] === 'titulo' ? 'Sem título' : '');
        }
    }

    async function onChange(e) {
        const input = e.target;
        if (!input.dataset.image || !input.files.length) return;
        const path = input.dataset.image;
        const kind = input.dataset.kind;

        try {
            const { dataUrl, sourceWidth } = await resizeImage(input.files[0], IMG_MAX[kind]);
            setPath(path, dataUrl);
            imageNotes[path] = sourceWidth < IMG_SMALL[kind]
                ? `Imagem pequena (${sourceWidth} px de largura): pode ficar borrada em telas grandes.`
                : '';
            markDirty();
            rerender();
        } catch (err) {
            showAlert('Não consegui ler essa imagem. Tente um arquivo JPG ou PNG.', 'error');
        }
    }

    function onClick(e) {
        const button = e.target.closest('[data-act]');
        if (!button || button.disabled) return;
        const index = Number(button.dataset.index);

        switch (button.dataset.act) {
            case 'preview': openPreview(); break;
            case 'close-preview': closePreview(); break;
            case 'publish': publish(); break;
            case 'logout': logout(); break;
            case 'add-item': addItem(button.dataset.path, JSON.parse(button.dataset.template)); break;
            case 'remove-item': removeItem(button.dataset.path, index); break;
            case 'obra-add': addObra(); break;
            case 'obra-toggle': toggleObra(index); break;
            case 'obra-up': moveObra(index, -1); break;
            case 'obra-down': moveObra(index, 1); break;
            case 'obra-remove': removeObra(index); break;
        }
    }

    function addItem(path, template) {
        const list = getPath(path) || [];
        list.push(template);
        setPath(path, list);
        markDirty();
        rerender();

        //foca o campo novo
        const i = list.length - 1;
        const first = typeof template === 'object' ? `.${Object.keys(template)[0]}` : '';
        const input = editorEl.querySelector(`[data-path="${path}.${i}${first}"]`);
        if (input) input.focus();
    }

    function removeItem(path, index) {
        getPath(path).splice(index, 1);
        markDirty();
        rerender();
    }

    // Obras

    function addObra() {
        const previous = state.obras[state.obras.length - 1];
        state.obras.push({
            id: '',
            titulo: '',
            subtitulo: '',
            autor: '',
            editora: previous ? previous.editora : '',
            edicao: '',
            genero: '',
            capa: '',
            papel: [''],
            expediente: [{ funcao: 'Revisão', nomes: 'Leonan Paulino' }],
            nota: '',
        });
        openObra = state.obras.length - 1;
        markDirty();
        render();

        const card = editorEl.querySelector(`[data-obra="${openObra}"]`);
        card.scrollIntoView({ behavior: 'smooth', block: 'start' });
        card.querySelector('input').focus({ preventScroll: true });
    }

    function toggleObra(index) {
        openObra = openObra === index ? -1 : index;
        rerender();
        if (openObra >= 0) editorEl.querySelector(`[data-obra="${openObra}"]`).scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    function moveObra(index, delta) {
        const target = index + delta;
        if (target < 0 || target >= state.obras.length) return;
        const [obra] = state.obras.splice(index, 1);
        state.obras.splice(target, 0, obra);
        if (openObra === index) openObra = target;
        else if (openObra === target) openObra = index;
        markDirty();
        rerender();
    }

    function removeObra(index) {
        const title = state.obras[index].titulo || 'esta obra';
        if (!confirm(`Remover "${title}"? Ela só sai do site quando você publicar.`)) return;
        state.obras.splice(index, 1);
        openObra = -1;
        markDirty();
        rerender();
    }

    //id = slug do link direto (#obra/<id>); obra nova ganha um a partir do titulo e nao muda mais
    function ensureIds() {
        const used = new Set(state.obras.map(o => o.id).filter(Boolean));
        state.obras.forEach(obra => {
            if (obra.id) return;
            const base = slugify(obra.titulo) || 'obra';
            let id = base;
            for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
            obra.id = id;
            used.add(id);
        });
    }

    function validate() {
        const problems = [];
        state.obras.forEach((obra, i) => {
            const name = obra.titulo ? `"${obra.titulo}"` : `Obra ${i + 1}`;
            if (!obra.titulo) problems.push(`Obra ${i + 1} está sem título`);
            if (!obra.capa) problems.push(`${name} está sem capa`);
        });
        return problems;
    }

    // Preview

    function openPreview() {
        ensureIds();
        previewEl.classList.add('is-open');
        previewEl.setAttribute('aria-hidden', 'false');
        document.body.classList.add('is-previewing');
        const obra = state.obras[openObra];
        loadPreview(obra ? '#obra/' + obra.id : '');
    }

    function closePreview() {
        previewEl.classList.remove('is-open');
        previewEl.setAttribute('aria-hidden', 'true');
        document.body.classList.remove('is-previewing');
    }

    //carrega o livro no iframe; ele pede o rascunho (preview-ready) e devolve as paginas que estouraram (overflow).
    //O iframe fica montado mesmo fechado (visibility), entao da pra conferir o tamanho antes de publicar.
    function loadPreview(hash = '') {
        return new Promise(resolve => {
            const timer = setTimeout(() => finish(null), PREVIEW_TIMEOUT);
            function finish(result) {
                clearTimeout(timer);
                previewResolve = null;
                resolve(result);
            }
            previewResolve = finish;
            frame.src = `index.html?preview=1&t=${Date.now()}${hash}`;
        });
    }

    function onFrameMessage(e) {
        if (e.origin !== location.origin || e.source !== frame.contentWindow || !e.data) return;

        if (e.data.type === 'preview-ready') {
            frame.contentWindow.postMessage({ type: 'draft', content: draftContent() }, location.origin);
        } else if (e.data.type === 'overflow') {
            showOverflow(e.data.pages);
            if (previewResolve) previewResolve(e.data.pages);
        }
    }

    //rascunho pro livro: imagens recem-publicadas trocadas pelo dataURL (o arquivo ainda nao esta no ar)
    function draftContent() {
        const draft = JSON.parse(JSON.stringify(state));
        draft.obras.forEach(obra => obra.capa = imgSrc(obra.capa));
        if (draft.textos.sobre) draft.textos.sobre.foto = imgSrc(draft.textos.sobre.foto);
        return draft;
    }

    function showOverflow(pages) {
        if (pages.length) {
            const list = pages.map(p => `<li>${esc(p.label)} <span class="ed-alert__page">(p. ${p.index})</span></li>`).join('');
            showAlert(`<strong>Texto demais em ${pages.length === 1 ? 'uma página' : pages.length + ' páginas'}</strong> (vai ficar cortado no livro):<ul>${list}</ul>Encurte o texto dessas páginas.`, 'warn', 'overflow');
        } else if (alertEl.dataset.kind === 'overflow') {
            hideAlert();
        }
    }

    // Publish

    async function publish() {
        if (busy) return;
        if (!dirty) {
            setStatus('Nada novo pra publicar.');
            return;
        }

        ensureIds();
        const problems = validate();
        if (problems.length) {
            showAlert('<strong>Antes de publicar:</strong><ul>' + problems.map(p => `<li>${esc(p)}</li>`).join('') + '</ul>', 'error');
            return;
        }

        setBusy(true, 'Conferindo o tamanho dos textos…');
        const overflow = await loadPreview();
        if (overflow && overflow.length) {
            const labels = overflow.map(p => '• ' + p.label).join('\n');
            if (!confirm(`Estas páginas estão com texto demais e vão ficar cortadas:\n${labels}\n\nPublicar mesmo assim?`)) {
                setBusy(false, 'Publicação cancelada.');
                return;
            }
        }

        setBusy(true, 'Publicando…');
        try {
            const stamp = Date.now().toString(36);
            const next = JSON.parse(JSON.stringify(state));
            const files = [];

            //imagem nova ganha nome unico: o GitHub Pages guarda cache e um nome repetido mostraria a antiga
            const upload = (dataUrl, dir, name) => {
                const path = `${dir}${name}-${stamp}.jpg`;
                files.push({ path, base64: dataUrl.split(',')[1] });
                imageCache[path] = dataUrl;
                return path;
            };
            next.obras.forEach(obra => {
                if (isData(obra.capa)) obra.capa = upload(obra.capa, IMG_DIR.capa, obra.id);
            });
            if (isData(next.textos.sobre && next.textos.sobre.foto)) {
                next.textos.sobre.foto = upload(next.textos.sobre.foto, IMG_DIR.foto, 'foto');
            }

            files.push({ path: TEXTOS_PATH, text: toJson(next.textos) });
            files.push({ path: OBRAS_PATH, text: toJson({ obras: next.obras }) });

            //imagens que nao sao mais usadas saem do repositorio (continuam no historico do git)
            const nowImages = imagesOf(next);
            const removed = loadedImages.filter(path => !nowImages.includes(path) && path.startsWith('assets/img/'));

            await commit(files, removed);

            state = next;
            loadedImages = nowImages;
            imageNotes = {};
            dirty = false;
            rerender();
            hideAlert();
            const time = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
            setBusy(false, `Publicado às ${time}. O site atualiza em cerca de 1 minuto.`);
        } catch (err) {
            console.error(err);
            setBusy(false, 'Não publicou.');
            showAlert('<strong>Não publicou:</strong> ' + esc(err.message) + (err.auth ? ' Peça pro David gerar uma chave nova.' : ''), 'error');
        }
    }

    // GitHub

    function readFile(path) {
        return gh('GET', `/contents/${path}?ref=${encodeURIComponent(cred.branch)}`, null, true);
    }

    //um commit so com tudo: ref -> commit base -> blobs -> tree -> commit -> move a ref.
    //Se a ref andou no meio (alguem publicou junto), o PATCH sem force falha e nada se perde.
    async function commit(files, removed) {
        const branch = cred.branch.split('/').map(encodeURIComponent).join('/');
        const ref = await gh('GET', `/git/ref/heads/${branch}`);
        const parent = ref.object.sha;
        const base = await gh('GET', `/git/commits/${parent}`);

        const tree = [];
        for (const file of files) {
            const blob = await gh('POST', '/git/blobs', file.base64
                ? { content: file.base64, encoding: 'base64' }
                : { content: file.text, encoding: 'utf-8' });
            tree.push({ path: file.path, mode: '100644', type: 'blob', sha: blob.sha });
        }

        let newTree;
        try {
            const deletions = removed.map(path => ({ path, mode: '100644', type: 'blob', sha: null }));
            newTree = await gh('POST', '/git/trees', { base_tree: base.tree.sha, tree: tree.concat(deletions) });
        } catch (err) {
            //apagar arquivo que ja nao existe da 422: publica sem a limpeza em vez de travar o Leonan
            if (!removed.length || err.status !== 422) throw err;
            newTree = await gh('POST', '/git/trees', { base_tree: base.tree.sha, tree });
        }

        const created = await gh('POST', '/git/commits', { message: COMMIT_MESSAGE, tree: newTree.sha, parents: [parent] });
        await gh('PATCH', `/git/refs/heads/${branch}`, { sha: created.sha });
    }

    async function gh(method, path, body, raw = false) {
        let res;
        try {
            res = await fetch(`${API}/repos/${cred.owner}/${cred.repo}${path}`, {
                method,
                cache: 'no-store',
                headers: {
                    Authorization: `Bearer ${cred.token}`,
                    Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
                    ...(body ? { 'Content-Type': 'application/json' } : {}),
                },
                body: body ? JSON.stringify(body) : undefined,
            });
        } catch (err) {
            throw new Error('Sem conexão com o GitHub. Confira a internet e tente de novo.');
        }
        if (!res.ok) throw ghError(res.status);
        return raw ? res.text() : res.json();
    }

    function ghError(status) {
        const messages = {
            401: 'A chave do GitHub venceu ou foi revogada.',
            403: 'A chave do GitHub não tem permissão pra isso.',
            404: 'Não achei o repositório ou o arquivo no GitHub.',
            409: 'O GitHub recusou: alguém publicou ao mesmo tempo. Tente de novo.',
            422: 'O GitHub recusou a alteração. Tente de novo em instantes.',
        };
        const err = new Error(messages[status] || `Erro do GitHub (${status}).`);
        err.status = status;
        err.auth = status === 401;
        return err;
    }

    // Images

    //reduz no navegador antes de subir (foto de celular tem 4000 px; o livro usa ~1000)
    async function resizeImage(file, [maxW, maxH]) {
        const bitmap = await createImageBitmap(file);
        const scale = Math.min(1, maxW / bitmap.width, maxH / bitmap.height);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(bitmap.width * scale);
        canvas.height = Math.round(bitmap.height * scale);

        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';     //PNG transparente vira fundo branco no JPG
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        return { dataUrl: canvas.toDataURL('image/jpeg', JPEG_QUALITY), sourceWidth: bitmap.width };
    }

    function imgSrc(value) {
        if (!value || isData(value)) return value || '';
        return imageCache[value] || value;
    }

    function imagesOf(content) {
        const list = [content.textos.sobre && content.textos.sobre.foto, ...content.obras.map(o => o.capa)];
        return list.filter(path => path && !isData(path));
    }

    function isData(value) {
        return typeof value === 'string' && value.startsWith('data:');
    }

    // UI

    function markDirty() {
        dirty = true;
        if (!busy) setStatus('Alterações ainda não publicadas.');
    }

    function setStatus(text) {
        statusEl.textContent = text;
    }

    function setBusy(on, text) {
        busy = on;
        document.querySelectorAll('[data-act="publish"], [data-act="preview"]').forEach(b => b.disabled = on);
        setStatus(text);
    }

    function showAlert(html, kind, tag = '') {
        alertEl.innerHTML = html;
        alertEl.className = `ed-alert ed-alert--${kind}`;
        alertEl.dataset.kind = tag;
        alertEl.hidden = false;
    }

    function hideAlert() {
        alertEl.hidden = true;
        alertEl.dataset.kind = '';
    }

    function autoGrow(textarea) {
        textarea.style.height = 'auto';
        textarea.style.height = textarea.scrollHeight + 2 + 'px';
    }

    // Helpers

    //caminho com pontos: 'textos.sobre.servicos.2', 'obras.0.expediente.1.nomes'
    function getPath(path) {
        return path.split('.').reduce((obj, key) => (obj == null ? undefined : obj[key]), state);
    }

    function setPath(path, value) {
        const keys = path.split('.');
        const last = keys.pop();
        const target = keys.reduce((obj, key) => obj[key], state);
        target[last] = value;
    }

    function slugify(text) {
        return String(text || '')
            .normalize('NFD').replace(/[̀-ͯ]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .slice(0, 60);
    }

    function toJson(value) {
        return JSON.stringify(value, null, 4) + '\n';
    }

    function esc(value) {
        return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }
})();
