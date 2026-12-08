# Extrai do PDF do portfolio as imagens que o site usa (foto + capas) pra assets/img.
# Regenerar: python tools/extract_pdf_assets.py "<pasta>/Portfólio Leonan Paulino.pdf"
# Os nomes Xn vem da estrutura interna do PDF (Canva); se o PDF for reexportado, conferir com -list.
#
# Uso:
#   python tools/extract_pdf_assets.py <pdf>          extrai pro assets/img
#   python tools/extract_pdf_assets.py <pdf> -list    lista paginas/imagens/tamanhos, nao grava nada

import os
import sys

import pypdf

# Const
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, 'assets', 'img')

# (pagina 1-based, nome da imagem no PDF) -> arquivo de saida relativo a OUT_DIR
ASSETS = {
    (1, 'X11.jpg'): 'leonan-congresso.jpg',
    (3, 'X15.jpg'): 'capas/a-gameleira.jpg',
    (4, 'X10.jpg'): 'capas/catarse.jpg',
    (5, 'X18.png'): 'capas/diario-do-esquizofrenico.png',
    (6, 'X19.jpg'): 'capas/catarina-aqui-e-acola.jpg',
}


def list_images(reader):
    for i, page in enumerate(reader.pages):
        for im in page.images:
            size = im.image.size if im.image else '?'
            print(f'p{i + 1} {im.name} {size}')


def extract(reader):
    found = set()
    for i, page in enumerate(reader.pages):
        for im in page.images:
            key = (i + 1, im.name)
            if key not in ASSETS:
                continue
            dst = os.path.join(OUT_DIR, ASSETS[key])
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            #raw bytes, sem reencode (jpg continua jpg, png continua png)
            with open(dst, 'wb') as f:
                f.write(im.data)
            found.add(key)
            print(f'{key[0]}:{key[1]} -> {os.path.relpath(dst, ROOT)} {im.image.size}')

    missing = set(ASSETS) - found
    for key in sorted(missing):
        print(f'NAO ACHEI {key[0]}:{key[1]} (PDF mudou? rodar com -list)')
    return not missing


# Start
if len(sys.argv) < 2:
    print(__doc__ or 'uso: extract_pdf_assets.py <pdf> [-list]')
    sys.exit(1)

pdf_reader = pypdf.PdfReader(sys.argv[1])
if '-list' in sys.argv:
    list_images(pdf_reader)
else:
    sys.exit(0 if extract(pdf_reader) else 1)
