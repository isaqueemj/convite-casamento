#!/usr/bin/env python3
"""
Script de deploy automatizado para PythonAnywhere via API oficial.
Envia todos os arquivos do projeto, o arquivo .env (privado), o banco de dados
casamento.db (com os presentes e padrinhos cadastrados) e as imagens de upload,
configura o WSGI e coloca o site no ar.

Uso:
    python deploy_pythonanywhere.py --user SEU_USUARIO --token SEU_API_TOKEN
"""

import argparse
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
import uuid

BASE_DIR = os.path.dirname(os.path.abspath(__file__))

ARQUIVOS_PARA_ENVIAR = [
    ".env",
    ".env.example",
    "app.py",
    "wsgi.py",
    "database.sql",
    "requirements.txt",
    "casamento.db",
    "static/css/style.css",
    "static/img/presente-padrao.svg",
    "static/js/admin.js",
    "static/js/confirmacao.js",
    "static/js/convite.js",
    "static/js/global.js",
    "static/js/padrinhos.js",
    "static/js/presentes.js",
    "templates/admin.html",
    "templates/admin_login.html",
    "templates/base.html",
    "templates/confirmacao.html",
    "templates/index.html",
    "templates/padrinhos.html",
    "templates/padrinhos_login.html",
    "templates/presentes.html",
]


def _multipart_file(field_name, filename, content_bytes):
    boundary = f"----WebKitFormBoundary{uuid.uuid4().hex}"
    header = (
        f"--{boundary}\r\n"
        f'Content-Disposition: form-data; name="{field_name}"; filename="{filename}"\r\n'
        f"Content-Type: application/octet-stream\r\n\r\n"
    ).encode("utf-8")
    footer = f"\r\n--{boundary}--\r\n".encode("utf-8")
    return header + content_bytes + footer, f"multipart/form-data; boundary={boundary}"


def api_request(host, token, method, path, data=None, headers=None):
    url = f"https://{host}/api/v0{path}"
    req_headers = {"Authorization": f"Token {token}"}
    if headers:
        req_headers.update(headers)
    req = urllib.request.Request(url, data=data, headers=req_headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            return resp.status, resp.read().decode("utf-8", errors="replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", errors="replace")


def upload_bytes(host, user, token, remote_path, content_bytes):
    body, content_type = _multipart_file("content", os.path.basename(remote_path), content_bytes)
    encoded_path = urllib.parse.quote(remote_path, safe="/")
    status, text = api_request(
        host,
        token,
        "POST",
        f"/user/{user}/files/path{encoded_path}",
        data=body,
        headers={"Content-Type": content_type},
    )
    if status not in (200, 201):
        raise RuntimeError(f"Falha ao enviar {remote_path} (HTTP {status}): {text}")


def main():
    parser = argparse.ArgumentParser(description="Deploy automatizado para PythonAnywhere")
    parser.add_argument("--user", required=True, help="Seu username do PythonAnywhere")
    parser.add_argument("--token", required=True, help="Seu API Token do PythonAnywhere")
    parser.add_argument("--host", default="www.pythonanywhere.com", help="www.pythonanywhere.com ou eu.pythonanywhere.com")
    args = parser.parse_args()

    user = args.user.strip()
    token = args.token.strip()
    host = args.host.strip()
    remote_root = f"/home/{user}/convite-casamento"

    print(f"==> Conectando ao PythonAnywhere como '{user}'...")
    status, text = api_request(host, token, "GET", f"/user/{user}/cpu/")
    if status != 200:
        print(f"ERRO de autenticacao (HTTP {status}): {text}")
        sys.exit(1)

    # Inclui tambem todos os uploads de presentes locais
    arquivos = list(ARQUIVOS_PARA_ENVIAR)
    uploads_dir = os.path.join(BASE_DIR, "static", "uploads", "presentes")
    if os.path.isdir(uploads_dir):
        for nome in os.listdir(uploads_dir):
            if os.path.isfile(os.path.join(uploads_dir, nome)):
                arquivos.append(f"static/uploads/presentes/{nome}")

    for rel in arquivos:
        local_path = os.path.join(BASE_DIR, rel.replace("/", os.sep))
        if not os.path.isfile(local_path):
            continue
        remote_path = f"{remote_root}/{rel}"
        with open(local_path, "rb") as f:
            conteudo = f.read()
        print(f"  -> Enviando {rel} ({len(conteudo)} bytes)...")
        upload_bytes(host, user, token, remote_path, conteudo)

    domain = f"{user}.pythonanywhere.com"
    wsgi_slug = domain.replace(".", "_").replace("-", "_")
    wsgi_remote = f"/var/www/{wsgi_slug}_wsgi.py"

    # Cria o Web App caso ainda nao exista
    print(f"==> Verificando Web App {domain}...")
    status, _ = api_request(host, token, "GET", f"/user/{user}/webapps/{domain}/")
    if status == 404:
        print("  -> Criando Web App Python 3.10...")
        payload = urllib.parse.urlencode({"domain_name": domain, "python_version": "python310"}).encode("utf-8")
        st, txt = api_request(
            host,
            token,
            "POST",
            f"/user/{user}/webapps/",
            data=payload,
            headers={"Content-Type": "application/x-www-form-urlencoded"},
        )
        if st not in (200, 201):
            print(f"  ! Aviso ao criar webapp (HTTP {st}): {txt}")

    wsgi_code = (
        "import os\n"
        "import sys\n"
        f"project_home = '{remote_root}'\n"
        "if project_home not in sys.path:\n"
        "    sys.path.insert(0, project_home)\n"
        "try:\n"
        "    from dotenv import load_dotenv\n"
        "    load_dotenv(os.path.join(project_home, '.env'))\n"
        "except ImportError:\n"
        "    pass\n"
        "from app import app as application\n"
    ).encode("utf-8")

    print(f"==> Configurando WSGI ({wsgi_remote})...")
    upload_bytes(host, user, token, wsgi_remote, wsgi_code)

    print("==> Recarregando o site...")
    st, txt = api_request(host, token, "POST", f"/user/{user}/webapps/{domain}/reload/")
    if st == 200:
        print("\n============================================================")
        print("SUCESSO! Seu site esta no ar 24h por dia em:")
        print(f"  https://{domain}/convite-casamento")
        print(f"  https://{domain}/save-the-date-2027/convite-casamento")
        print("============================================================")
    else:
        print(f"Aviso ao recarregar (HTTP {st}): {txt}")


if __name__ == "__main__":
    main()
