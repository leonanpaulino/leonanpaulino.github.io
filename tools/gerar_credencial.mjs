// Gera admin/credencial.json: a chave do GitHub (fine-grained, so este repositorio, Contents read/write)
// criptografada com a senha do Leonan. O /editar.html baixa esse arquivo e abre com a senha digitada.
// O arquivo e publico (esta no site), entao a seguranca e a senha: use uma longa, frase de 4+ palavras.
//
// Regenerar (senha nova, chave nova ou chave vencida):
//   node tools/gerar_credencial.mjs -repo dono/repo [-branch main] [-out admin/credencial.json] [-nocheck]
// Sem terminal interativo: EDITOR_TOKEN e EDITOR_SENHA no ambiente.
// Depois: commitar o admin/credencial.json. Trocou a chave? Revogar a antiga no GitHub.

import { webcrypto, randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import readline from 'node:readline';

// Const
const ITERATIONS = 600000;       // PBKDF2-SHA256; o editor le do arquivo, entao subir aqui nao quebra nada
const MIN_PASSWORD = 10;
const DEFAULT_OUT = 'admin/credencial.json';
const DEFAULT_BRANCH = 'main';
const API = 'https://api.github.com';

const { subtle } = webcrypto;

// Start
const args = parseArgs(process.argv.slice(2));
if (!args.repo || !/^[\w.-]+\/[\w.-]+$/.test(args.repo)) {
    console.error('Uso: node tools/gerar_credencial.mjs -repo dono/repo [-branch main] [-out admin/credencial.json] [-nocheck]');
    process.exit(1);
}
const [owner, repo] = args.repo.split('/');
const branch = args.branch || DEFAULT_BRANCH;
const out = args.out || DEFAULT_OUT;

const token = (process.env.EDITOR_TOKEN || await ask('Chave do GitHub (token): ', true)).trim();
if (!token) fail('Sem chave, nada feito.');

let password = process.env.EDITOR_SENHA;
if (!password) {
    password = await ask('Senha do editor: ', true);
    const again = await ask('Repita a senha: ', true);
    if (password !== again) fail('As senhas não batem.');
}
if (!password) fail('Senha vazia, nada feito.');
password = password.normalize('NFC');   //mesmo tratamento do editor: acento digitado de qualquer jeito vira igual
//conferencia visual: terminal com encoding errado transforma "é" em 2+ caracteres e a senha nao abriria no site
const nonAscii = [...password].filter(c => c.charCodeAt(0) > 127).join(' ');
console.log(`Senha com ${[...password].length} caracteres${nonAscii ? `; acentos lidos: ${nonAscii}` : ''}.`);
if (password.length < MIN_PASSWORD) {
    console.warn(`Aviso: senha com menos de ${MIN_PASSWORD} caracteres. O arquivo é público; senha curta dá pra adivinhar por força bruta.`);
}

if (!args.nocheck) await checkToken();

//encrypt
const payload = { token, owner, repo, branch };
const salt = randomBytes(16);
const iv = randomBytes(12);
const key = await deriveKey(password, salt, ['encrypt', 'decrypt']);
const data = await subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(payload)));

//confere a volta antes de gravar (mesmo caminho do editor)
const back = JSON.parse(new TextDecoder().decode(await subtle.decrypt({ name: 'AES-GCM', iv }, key, data)));
if (back.token !== token) fail('A conferência da criptografia falhou; nada foi gravado.');

const file = {
    v: 1,
    kdf: 'PBKDF2-SHA256',
    iterations: ITERATIONS,
    salt: b64(salt),
    iv: b64(iv),
    data: b64(new Uint8Array(data)),
};
await mkdir(dirname(out), { recursive: true });
await writeFile(out, JSON.stringify(file, null, 4) + '\n');

console.log(`${out} gerado para ${owner}/${repo} (${branch}).`);
console.log('Agora: commitar esse arquivo e passar a senha pro Leonan por um canal privado.');

// Internal

async function deriveKey(secret, saltBytes, usages) {
    const baseKey = await subtle.importKey('raw', new TextEncoder().encode(secret), 'PBKDF2', false, ['deriveKey']);
    return subtle.deriveKey(
        { name: 'PBKDF2', salt: saltBytes, iterations: ITERATIONS, hash: 'SHA-256' },
        baseKey,
        { name: 'AES-GCM', length: 256 },
        false,
        usages,
    );
}

//so leitura: a chave enxerga o repositorio e a branch existe. Escrita so da pra provar publicando.
async function checkToken() {
    const headers = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'gerar-credencial' };
    let res;
    try {
        res = await fetch(`${API}/repos/${owner}/${repo}`, { headers });
    } catch (err) {
        fail('Sem conexão com o GitHub pra conferir a chave (use -nocheck pra pular).');
    }
    if (res.status === 401) fail('O GitHub recusou a chave (401): token errado, vencido ou revogado.');
    if (res.status === 404) fail(`A chave não enxerga ${owner}/${repo} (404). Confira o nome e se o token inclui esse repositório.`);
    if (!res.ok) fail(`O GitHub respondeu ${res.status} ao conferir a chave.`);

    const info = await res.json();
    const branchRes = await fetch(`${API}/repos/${owner}/${repo}/branches/${encodeURIComponent(branch)}`, { headers });
    if (!branchRes.ok) fail(`A branch "${branch}" não existe em ${owner}/${repo} (a padrão é "${info.default_branch}").`);
    console.log(`Chave ok: enxerga ${info.full_name}, branch ${branch}.`);
}

//-repo x / --repo x / -repo=x; flag sem valor vira true
function parseArgs(list) {
    const result = {};
    for (let i = 0; i < list.length; i++) {
        const match = list[i].match(/^--?([\w-]+)(?:=(.*))?$/);
        if (!match) continue;
        const [, name, inline] = match;
        if (inline !== undefined) result[name] = inline;
        else if (list[i + 1] && !list[i + 1].startsWith('-')) result[name] = list[++i];
        else result[name] = true;
    }
    return result;
}

//pergunta no terminal; hidden = mostra * no lugar do que e digitado (senha/token)
//A versao antiga mutava o readline trocando rl._writeToOutput: no Node 24 o readline usa um simbolo interno,
//o override nao pega e o prompt ainda era apagado pelo refresh da linha. Aqui le em raw mode, sem readline.
/*
function ask(question, hidden = false) {
    return new Promise(resolve => {
        const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
        process.stdout.write(question);
        if (hidden) rl._writeToOutput = () => {};
        rl.question('', answer => {
            rl.close();
            if (hidden) process.stdout.write('\n');
            resolve(answer);
        });
    });
}
*/
function ask(question, hidden = false) {
    //sem terminal (entrada redirecionada) ou pergunta normal: readline simples
    if (!hidden || !process.stdin.isTTY) {
        return new Promise(resolve => {
            const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: false });
            process.stdout.write(question);
            rl.once('line', answer => {
                rl.close();
                resolve(answer);
            });
        });
    }

    return new Promise(resolve => {
        const stdin = process.stdin;
        let value = [];     //array de caracteres: backspace tira um acento inteiro, nao meio
        process.stdout.write(question);
        stdin.setRawMode(true);
        stdin.setEncoding('utf8');
        stdin.resume();
        stdin.on('data', onData);

        function onData(chunk) {
            //tira sequencias de controle (setas, colagem com bracketed paste)
            for (const ch of chunk.replace(/\x1b\[[0-9;]*[~A-Za-z]/g, '')) {
                if (ch === '\r' || ch === '\n') return finish();
                if (ch === '\u0003') {   //Ctrl+C
                    stdin.setRawMode(false);
                    process.stdout.write('\n');
                    process.exit(130);
                }
                if (ch === '\u0008' || ch === '\u007f') {
                    if (value.length) {
                        value.pop();
                        process.stdout.write('\b \b');
                    }
                    continue;
                }
                if (ch < ' ') continue;
                value.push(ch);
                process.stdout.write('*');
            }
        }

        function finish() {
            stdin.removeListener('data', onData);
            stdin.setRawMode(false);
            stdin.pause();
            process.stdout.write('\n');
            resolve(value.join(''));
        }
    });
}

function b64(bytes) {
    return Buffer.from(bytes).toString('base64');
}

function fail(message) {
    console.error(message);
    process.exit(1);
}
