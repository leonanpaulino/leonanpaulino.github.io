# Leonan Paulino · Portfólio editorial

Portfólio do Leonan Paulino (revisor de textos e assistente editorial) em formato de livro, com virada de página.
Site estático, sem build: HTML, CSS e JS puros, pronto pro GitHub Pages.
Tem uma página de edição com senha (`/editar.html`) pra ele mesmo mudar textos e obras.

## Rodar local

```
python -m http.server 5173
```

Abrir http://localhost:5173. Precisa do servidor: o conteúdo vem de `content/*.json` via `fetch`, e abrir o
`index.html` direto do disco (`file://`) não carrega o texto.

## Estrutura

| Caminho | O quê |
|---|---|
| `index.html` | Esqueleto do livro (capa, rosto, ficha, sumário, capítulos, contato, contracapa); os textos vêm do JSON |
| `content/textos.json` | Textos de cada capítulo, contatos e contracapa |
| `content/obras.json` | Catálogo das obras. Cada entrada vira uma página dupla (capa + ficha), um item no sumário e na estante |
| `js/book.js` | Preenche os textos, gera as páginas das obras, sumário, cabeçalho/fólio; inicia o StPageFlip; navegação |
| `editar.html`, `js/editor.js`, `css/editor.css` | Editor com senha |
| `admin/credencial.json` | Chave do GitHub criptografada com a senha do editor (gerada pelo script abaixo) |
| `css/base.css` | Paleta, fontes, fundo (mesa) |
| `css/book.css` | Papel, capa dura, guarda, controles |
| `css/pages.css` | Conteúdo de cada tipo de página e as marcas da caneta de revisão |
| `assets/img/` | Foto e capas |
| `vendor/page-flip/` | [StPageFlip](https://github.com/Nodlik/StPageFlip) 2.0.7 (MIT), copiado do npm |
| `tools/gerar_credencial.mjs` | Gera o `admin/credencial.json` |
| `tools/extract_pdf_assets.py` | Extrai foto e capas do PDF original do portfólio |
| `js/obras.js` | Desativado (comentado). O catálogo foi pro `content/obras.json` |

## Marcações no texto

Valem em qualquer campo, no editor ou direto no JSON:

- `*texto*` vira itálico.
- `[errado|certo]` vira correção de caneta vermelha (risca o errado, escreve o certo por cima).
- Linha em branco separa parágrafos.
- O nome "Leonan Paulino" no expediente é circulado automaticamente.

## Editor (`/editar.html`)

O Leonan abre `…/editar.html`, digita a senha e edita textos, obras (adicionar, remover, reordenar, trocar capa)
e a foto. **Pré-visualizar** mostra o livro com as mudanças antes de ir pro ar e avisa se alguma página ficou
com texto demais. **Publicar** grava tudo num commit só no repositório; o GitHub Pages atualiza em ~1 minuto.

Como funciona: `admin/credencial.json` guarda uma chave do GitHub criptografada (PBKDF2 + AES-GCM) com a senha.
O navegador abre a chave com a senha digitada e usa a API do GitHub pra ler e gravar `content/` e as imagens.
As imagens são reduzidas no navegador antes de subir (capa até 1000×1500, foto até 1400×1400, JPG). Imagem
que deixa de ser usada sai do repositório (continua no histórico do git).

### Configurar (uma vez, e de novo quando a chave vencer ou a senha mudar)

1. **Criar a chave no GitHub** (logado na conta dona da organização): Settings → Developer settings → Personal access
   tokens → *Fine-grained tokens* → Generate new token.
   - Resource owner: a organização `leonanpaulino` (não a conta pessoal; dono da organização não precisa de aprovação).
   - Repository access: *Only select repositories* → só este repositório.
   - Permissions → Repository permissions → **Contents: Read and write** (o resto fica como está).
   - Expiration: a mais longa que der (1 ano) e anotar a data.
2. **Gerar a credencial** na raiz do projeto:
   ```
   node tools/gerar_credencial.mjs -repo leonanpaulino/leonanpaulino.github.io
   ```
   Pede a chave e a senha (duas vezes), sem mostrar na tela. Confere se a chave enxerga o repositório
   (`-nocheck` pula) e mostra quantos caracteres e quais acentos leu da senha: se o número não bater, o
   terminal estragou o acento e a senha não vai abrir no site. Branch diferente de `main`: `-branch nome`.
3. **Commitar** o `admin/credencial.json` e mandar a senha pro Leonan por um canal privado.

### Cuidados

- O `admin/credencial.json` é público (está no site); a proteção é a senha. Senha longa (frase de 4+ palavras)
  aguenta tentativa por força bruta; senha curta não.
- A chave só mexe neste repositório e só em arquivos. Vazou ou o Leonan saiu? Revogar a chave no GitHub
  (mesma tela onde foi criada) e gerar outra credencial.
- Chave vencida: o editor avisa "A chave do GitHub venceu ou foi revogada". Gerar chave nova e refazer o passo 2.
- A senha fica guardada só na aba aberta (sessionStorage); fechar a aba pede de novo.

## Adicionar uma obra sem o editor

1. Pôr a capa em `assets/img/capas/<slug>.jpg` (ideal: 900 px de largura ou mais).
2. Adicionar uma entrada em `content/obras.json` (mesmos campos das outras; `id` é o slug do link direto).

Sumário, numeração, ficha catalográfica (nº de páginas), estante e os números da abertura de "Obras" se
atualizam sozinhos. A estante cabe até 12 obras com folga (2 colunas até 4, 3 até 9, depois 4); passando
de 16 as capas ficam pequenas demais e a página estoura.

## Links diretos

Cada seção tem âncora: `#sumario`, `#sobre`, `#trajetoria`, `#obras`, `#obra/<id>`, `#contato`.
Dá pra mandar o link de um livro específico, por exemplo `…/#obra/catarse`.

## Publicar no GitHub Pages

1. Criar o repositório e subir os arquivos (o `.nojekyll` vai junto: serve os arquivos como estão).
   O repositório se chama `leonanpaulino.github.io`, na organização `leonanpaulino`: com esse nome o
   Pages publica na raiz (https://leonanpaulino.github.io/) em vez de numa subpasta.
2. Settings → Pages → Source: *Deploy from a branch*, branch `main`, pasta `/ (root)`.
3. `og:url`, `og:image` e `canonical` no `index.html` apontam pro endereço do Pages
   (https://leonanpaulino.github.io/); trocar se o site for pra um domínio próprio.
4. Configurar o editor (seção acima).
