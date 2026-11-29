"""
Convite de Casamento - Isaque & Ana Luiza
=========================================

Aplicação Flask. A ÚNICA fonte de verdade dos dados é o SQLite (`casamento.db`).
O antigo `dados.json` foi arquivado em `legado/` e pode ser importado com:

    flask --app app importar-json

Configuração sensível (SECRET_KEY, senha do ADM etc.) fica no arquivo `.env`
(veja `.env.example`).
"""

import hmac
import json
import os
import re
import secrets
import sqlite3
import time
import uuid
from collections import defaultdict, deque
from datetime import datetime, timedelta
from functools import wraps
from urllib.parse import parse_qs, quote, urlparse

from flask import Flask, Response, jsonify, redirect, render_template, request, send_from_directory, session, url_for
from werkzeug.exceptions import RequestEntityTooLarge
from werkzeug.middleware.proxy_fix import ProxyFix
from werkzeug.security import check_password_hash, generate_password_hash

BASE_DIR = os.path.dirname(os.path.abspath(__file__))

try:  # python-dotenv é opcional, mas recomendado
    from dotenv import load_dotenv

    load_dotenv(os.path.join(BASE_DIR, ".env"))
except ImportError:  # pragma: no cover
    pass


# =========================================================
# CONFIGURAÇÃO GERAL
# =========================================================
def _env_bool(nome, padrao=False):
    valor = os.environ.get(nome)
    if valor is None:
        return padrao
    return valor.strip().lower() in {"1", "true", "sim", "yes", "on"}


def _carregar_secret_key():
    """Usa SECRET_KEY do ambiente; se não existir, gera e persiste uma chave local."""
    chave = (os.environ.get("SECRET_KEY") or "").strip()
    if chave:
        return chave
    caminho = os.path.join(BASE_DIR, "instance", "secret_key")
    if os.path.exists(caminho):
        with open(caminho, "r", encoding="utf-8") as f:
            chave = f.read().strip()
        if chave:
            return chave
    os.makedirs(os.path.dirname(caminho), exist_ok=True)
    chave = secrets.token_hex(32)
    with open(caminho, "w", encoding="utf-8") as f:
        f.write(chave)
    return chave


DB_PATH = os.environ.get("DATABASE_PATH") or os.path.join(BASE_DIR, "casamento.db")
SCHEMA_PATH = os.path.join(BASE_DIR, "database.sql")
UPLOAD_FOLDER = os.environ.get("UPLOAD_FOLDER") or os.path.join(BASE_DIR, "static", "uploads", "presentes")
UPLOAD_URL_PREFIX = "/static/uploads/presentes/"
FOTOS_UPLOAD_FOLDER = os.environ.get("FOTOS_UPLOAD_FOLDER") or os.path.join(BASE_DIR, "static", "uploads", "fotos")
FOTOS_URL_PREFIX = "/static/uploads/fotos/"
FALLBACK_IMG_URL = "/static/img/presente-padrao.svg"
os.makedirs(UPLOAD_FOLDER, exist_ok=True)
os.makedirs(FOTOS_UPLOAD_FOLDER, exist_ok=True)

MAX_UPLOAD_MB = 8

app = Flask(__name__)
app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=1)
app.config.update(
    SECRET_KEY=_carregar_secret_key(),
    MAX_CONTENT_LENGTH=MAX_UPLOAD_MB * 1024 * 1024,
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_SECURE=_env_bool("SESSION_COOKIE_SECURE", False),
    PERMANENT_SESSION_LIFETIME=timedelta(days=7),
    SEND_FILE_MAX_AGE_DEFAULT=86400,
    JSON_AS_ASCII=False,
)

# =========================================================
# CREDENCIAIS DO ADMINISTRADOR (NOIVOS)
# =========================================================
SENHA_ADMIN_PADRAO = "123456"
ADMIN_USER = (os.environ.get("ADMIN_USER") or "noivos").strip().lower()
_admin_hash_env = (os.environ.get("ADMIN_PASSWORD_HASH") or "").strip()
_admin_senha_env = (os.environ.get("ADMIN_PASSWORD") or SENHA_ADMIN_PADRAO).strip()
ADMIN_PASSWORD_HASH = _admin_hash_env or generate_password_hash(_admin_senha_env)
ADMIN_USANDO_SENHA_PADRAO = not _admin_hash_env and _admin_senha_env == SENHA_ADMIN_PADRAO

# =========================================================
# CONFIGURAÇÕES DO CASAMENTO (LIDAS DO .env + PAINEL ADM)
# =========================================================
DEFAULT_CONFIG_CASAMENTO = {
    "noivos": os.environ.get("NOIVOS", "Noivo & Noiva"),
    "data_exibicao": os.environ.get("DATA_EXIBICAO", "8 de Maio de 2027"),
    "horario_exibicao": os.environ.get("HORARIO_EXIBICAO", "17h00"),
    "data_iso": os.environ.get("DATA_ISO", "2027-05-08T17:00:00-03:00"),
    "local": os.environ.get("LOCAL_CASAMENTO", "Local do Casamento"),
    "endereco": os.environ.get("ENDERECO_CASAMENTO", "Endereço informado no convite"),
    "referencia": os.environ.get("REFERENCIA_CASAMENTO", "Estacionamento no local."),
    "maps_url": os.environ.get("MAPS_URL", "https://maps.google.com"),
    "waze_url": os.environ.get("WAZE_URL", "https://waze.com/ul"),
    "maps_embed_url": os.environ.get("MAPS_EMBED_URL", ""),
    "chave_pix": os.environ.get("CHAVE_PIX", "pix@exemplo.com"),
    "whatsapp_noivos": os.environ.get("WHATSAPP_NOIVOS", "5500900000000"),
    "fotos_casamento_liberadas": False,
    "historia_titulo": "Nossa História",
    "historia_subtitulo": "Como nossos caminhos se cruzaram e nos trouxeram até o altar",
    "historia_texto": (
        "Cada grande história de amor começa nos detalhes. Desde o primeiro olhar e as primeiras conversas, "
        "descobrimos um no outro a parceria, a leveza e a certeza de que queríamos construir uma vida inteira juntos.\n\n"
        "Entre sorrisos, sonhos compartilhados e o carinho de nossas famílias e amigos, chegou o momento de celebrar "
        "o nosso 'sim' diante de Deus e de todos que fazem parte da nossa caminhada."
    ),
}
CONFIG_CASAMENTO = dict(DEFAULT_CONFIG_CASAMENTO)
CONFIG_META_KEYS = (
    "noivos",
    "data_exibicao",
    "horario_exibicao",
    "local",
    "endereco",
    "referencia",
    "maps_url",
    "waze_url",
    "maps_embed_url",
    "chave_pix",
    "whatsapp_noivos",
    "fotos_casamento_liberadas",
    "historia_titulo",
    "historia_subtitulo",
    "historia_texto",
)

MANUAL_PADRINHOS = {
    "paleta": [
        {"nome": "Verde Oliva", "hex": "#6B7B54"},
        {"nome": "Sálvia", "hex": "#8FA382"},
        {"nome": "Musgo Suave", "hex": "#4E5D42"},
        {"nome": "Eucalipto", "hex": "#A9B89E"},
    ],
    "traje_madrinhas": "Vestido longo e fluido em qualquer tom da paleta verde acima. Evite estampas, branco, off-white ou tons muito escuros.",
    "traje_padrinhos": "Terno cinza médio ou chumbo, camisa branca lisa, sapato social preto ou marrom escuro e a gravata entregue na caixa-convite.",
    "cronograma": [
        {"horario": "Ensaio", "titulo": "Ensaio da Cerimônia", "detalhe": "Sexta-feira anterior ao casamento, às 19h00, no local do evento."},
        {"horario": "15h30", "titulo": "Chegada dos Padrinhos", "detalhe": "Cheguem com 1 hora de antecedência para alinhamento do cortejo."},
        {"horario": "15h50", "titulo": "Fotos Exclusivas", "detalhe": "Sessão rápida de fotos no jardim com os noivos antes da cerimônia."},
        {"horario": "16h30", "titulo": "Início do Cortejo", "detalhe": "Hora de brilhar no altar e celebrar conosco!"},
    ],
}

# =========================================================
# REGRAS DE VALIDAÇÃO
# =========================================================
PARENTESCOS = {"Pai", "Mãe", "Irmão", "Irmã", "Cônjuge/Parceiro(a)", "Filho(a)", "Outro"}
FAIXAS_ETARIAS = {"Adulto", "Criança"}
PAPEIS_PADRINHO = {"Padrinho", "Madrinha", "Casal de Padrinhos"}
CHECKLIST_CHAVES = ("confirmou_convite", "escolheu_traje", "confirmou_ensaio", "retirou_kit")
MAX_ACOMPANHANTES = 15

DDDS_VALIDOS = (
    set(range(11, 20)) | {21, 22, 24, 27, 28} | {31, 32, 33, 34, 35, 37, 38}
    | set(range(41, 50)) | {51, 53, 54, 55} | set(range(61, 70))
    | {71, 73, 74, 75, 77, 79} | set(range(81, 90)) | set(range(91, 100))
)

RE_NOME = re.compile(r"^[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ'´`.\- ]*$")
RE_EMAIL = re.compile(r"^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$")
RE_USUARIO = re.compile(r"^[a-z0-9][a-z0-9._-]{2,29}$")
RE_ARQUIVO_UPLOAD = re.compile(r"^[a-f0-9]{32}\.(png|jpg|webp|gif)$")


class ErroValidacao(ValueError):
    """Erro de validação com mensagem amigável para o usuário."""


def limpar_texto(valor, max_len=500):
    texto = re.sub(r"\s+", " ", str(valor or "")).strip()
    return texto[:max_len]


def limpar_texto_longo(valor, max_len=500):
    """Mantém quebras de linha (observações / recados), mas limita o tamanho."""
    texto = str(valor or "").replace("\r\n", "\n").strip()
    texto = re.sub(r"\n{3,}", "\n\n", texto)
    if len(texto) > max_len:
        raise ErroValidacao(f"O texto pode ter no máximo {max_len} caracteres.")
    return texto


def validar_nome(valor, campo="Nome", exigir_sobrenome=False, min_len=2, max_len=100):
    nome = limpar_texto(valor, 200)
    if len(nome) < min_len:
        raise ErroValidacao(f"{campo}: informe pelo menos {min_len} letras.")
    if len(nome) > max_len:
        raise ErroValidacao(f"{campo}: use no máximo {max_len} caracteres.")
    if not RE_NOME.match(nome):
        raise ErroValidacao(f"{campo}: use apenas letras, espaços, hífen ou apóstrofo.")
    if exigir_sobrenome and len([p for p in nome.split(" ") if len(p) >= 2]) < 2:
        raise ErroValidacao(f"{campo}: informe nome e sobrenome.")
    return nome


def normalizar_telefone(valor):
    """Retorna (digitos, formatado) ou lança ErroValidacao."""
    digitos = re.sub(r"\D", "", str(valor or ""))
    if digitos.startswith("55") and len(digitos) in (12, 13):
        digitos = digitos[2:]
    if digitos.startswith("0") and len(digitos) in (11, 12):
        digitos = digitos[1:]
    if len(digitos) not in (10, 11):
        raise ErroValidacao("Informe um WhatsApp válido com DDD, ex.: (45) 99999-9999.")
    if int(digitos[:2]) not in DDDS_VALIDOS:
        raise ErroValidacao("O DDD informado não existe. Confira o número.")
    if len(digitos) == 11 and digitos[2] != "9":
        raise ErroValidacao("Celulares com 11 dígitos devem começar com 9 após o DDD.")
    if len(set(digitos[2:])) == 1:
        raise ErroValidacao("Informe um número de telefone real.")
    if len(digitos) == 11:
        formatado = f"({digitos[:2]}) {digitos[2:7]}-{digitos[7:]}"
    else:
        formatado = f"({digitos[:2]}) {digitos[2:6]}-{digitos[6:]}"
    return digitos, formatado


def normalizar_whatsapp_destino(valor):
    """
    Garante um número de WhatsApp brasileiro válido no padrão internacional
    exigido pelo https://wa.me/55DDDNUMERO (apenas dígitos, sem +, espaços,
    parênteses ou traços). Retorna (wa_digits, telefone_formatado).
    """
    digitos, formatado = normalizar_telefone(valor)
    return "55" + digitos, formatado


def extrair_maps_embed_url(valor, endereco="", local=""):
    """
    Aceita um código <iframe src="..."> colado do Google Maps, uma URL embed
    direta ou gera automaticamente a URL de incorporação a partir do endereço.
    """
    bruto = (valor or "").strip()
    if bruto:
        m = re.search(r'src=["\']([^"\']+)["\']', bruto, re.I)
        if m:
            bruto = m.group(1).strip()
        if re.match(r"^https://(www\.)?google\.[a-z.]+/maps", bruto, re.I) or "maps.google." in bruto.lower():
            if "/embed" in bruto or "output=embed" in bruto:
                return bruto
    consulta = ", ".join(p for p in (local.strip(), endereco.strip()) if p and p != "Endereço informado no convite")
    if consulta:
        return f"https://maps.google.com/maps?q={quote(consulta)}&t=&z=16&ie=UTF8&iwloc=&output=embed"
    return ""


def validar_email(valor):
    email = limpar_texto(valor, 200).lower()
    if not email:
        return ""
    if len(email) > 120 or not RE_EMAIL.match(email) or ".." in email:
        raise ErroValidacao("Informe um e-mail válido ou deixe o campo em branco.")
    return email


def validar_usuario(valor):
    usuario = limpar_texto(valor, 100).lower()
    if not RE_USUARIO.match(usuario):
        raise ErroValidacao(
            "Usuário inválido: use de 3 a 30 caracteres, apenas letras minúsculas, números, ponto, hífen ou sublinhado (sem espaços nem acentos)."
        )
    if usuario == ADMIN_USER:
        raise ErroValidacao("Este usuário é reservado para o painel dos noivos.")
    return usuario


def validar_senha(valor, usuario=""):
    senha = str(valor or "")
    if senha != senha.strip():
        raise ErroValidacao("A senha não pode começar nem terminar com espaço.")
    if len(senha) < 6:
        raise ErroValidacao("A senha deve ter pelo menos 6 caracteres.")
    if len(senha) > 128:
        raise ErroValidacao("A senha deve ter no máximo 128 caracteres.")
    if usuario and senha.lower() == usuario.lower():
        raise ErroValidacao("A senha não pode ser igual ao usuário.")
    if senha in {"123456", "1234567", "12345678", "senha123", "abcdef", "000000", "111111"}:
        raise ErroValidacao("Essa senha é fácil demais de adivinhar. Escolha outra.")
    return senha


def validar_valor(valor):
    try:
        numero = round(float(str(valor).replace(",", ".")), 2)
    except (TypeError, ValueError):
        raise ErroValidacao("Informe um valor numérico válido.")
    if numero < 0 or numero > 1_000_000:
        raise ErroValidacao("O valor deve estar entre R$ 0,00 e R$ 1.000.000,00.")
    return numero


# =========================================================
# LINKS (LOJA) E IMAGENS DOS PRESENTES
# =========================================================
def _host_google(host):
    host = (host or "").lower()
    return host == "google.com" or host.startswith("google.") or ".google." in host or host.endswith(".google.com")


def _desembrulhar_google(url, parametros):
    """Links copiados do Google (google.com/url?..., /imgres?...) não são o destino real."""
    partes = urlparse(url)
    if not _host_google(partes.netloc):
        return url
    qs = parse_qs(partes.query)
    for p in parametros:
        if qs.get(p):
            return qs[p][0]
    return url


def normalizar_link_loja(valor):
    """Valida/normaliza o link externo da loja. Retorna '' quando vazio."""
    link = (valor or "").strip()
    if not link:
        return ""
    if " " in link:
        raise ErroValidacao("O link da loja não pode conter espaços.")
    if not re.match(r"^https?://", link, re.I):
        if re.match(r"^[\w.-]+\.[a-z]{2,}(/|$)", link, re.I):
            link = "https://" + link
        else:
            raise ErroValidacao("O link da loja deve começar com https:// (copie o endereço completo da página do produto).")
    link = _desembrulhar_google(link, ("adurl", "url", "q"))
    partes = urlparse(link)
    if partes.scheme.lower() not in ("http", "https") or not partes.netloc or "." not in partes.netloc:
        raise ErroValidacao("Link da loja inválido. Copie o endereço completo da página do produto.")
    if _host_google(partes.netloc) and partes.path.startswith(("/search", "/imgres", "/aclk", "/url")):
        raise ErroValidacao("Esse é um link de pesquisa/anúncio do Google. Abra a página do produto na loja e copie o endereço dela.")
    if len(link) > 2000:
        raise ErroValidacao("O link da loja é longo demais (máx. 2000 caracteres).")
    return link


def caminho_upload_local(url):
    """Converte '/static/uploads/(presentes|fotos)/<arquivo>' no caminho do disco (ou None)."""
    if not url:
        return None
    for prefixo, pasta in ((UPLOAD_URL_PREFIX, UPLOAD_FOLDER), (FOTOS_URL_PREFIX, FOTOS_UPLOAD_FOLDER)):
        if url.startswith(prefixo):
            nome = url[len(prefixo):].split("?", 1)[0]
            if not RE_ARQUIVO_UPLOAD.match(nome):
                return None
            return os.path.join(pasta, nome)
    return None


def normalizar_imagem_url(valor):
    """Valida a imagem do presente: upload local/banco existente ou URL http(s) direta da imagem."""
    url = (valor or "").strip()
    if not url:
        return ""
    if url.startswith("/"):
        caminho = caminho_upload_local(url)
        if not caminho:
            raise ErroValidacao("Caminho de imagem local inválido. Envie a foto novamente pelo painel.")
        if not os.path.isfile(caminho):
            with conexao() as conn:
                no_banco = conn.execute("SELECT 1 FROM uploads_binarios WHERE caminho = ? LIMIT 1", (url,)).fetchone()
            if not no_banco:
                raise ErroValidacao("A foto enviada não foi encontrada no servidor. Envie-a novamente.")
        return url
    if url.lower().startswith("data:"):
        raise ErroValidacao("Use o botão de upload para enviar a foto (imagens coladas como texto não são aceitas).")
    if not re.match(r"^https?://", url, re.I):
        raise ErroValidacao("O endereço da imagem deve começar com https://")
    url = _desembrulhar_google(url, ("imgurl", "url", "q"))
    partes = urlparse(url)
    if partes.scheme.lower() not in ("http", "https") or not partes.netloc:
        raise ErroValidacao("Endereço de imagem inválido.")
    if _host_google(partes.netloc) and partes.path.startswith(("/search", "/imgres", "/url")):
        raise ErroValidacao(
            "Esse é um link de pesquisa do Google, não da imagem. Clique com o botão direito na foto > 'Copiar endereço da imagem', ou baixe a foto e use o upload."
        )
    if len(url) > 2000:
        raise ErroValidacao("O endereço da imagem é longo demais.")
    return url


def resolver_imagem_exibicao(url):
    """Retorna a URL que o navegador deve carregar, caindo no placeholder quando inválida."""
    try:
        normalizada = normalizar_imagem_url(url)
    except ErroValidacao:
        return FALLBACK_IMG_URL
    return normalizada or FALLBACK_IMG_URL


def detectar_tipo_imagem(cabecalho):
    """Identifica o formato real pelo conteúdo (assinatura binária), não pelo nome do arquivo."""
    if cabecalho.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if cabecalho.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if cabecalho[:6] in (b"GIF87a", b"GIF89a"):
        return "gif"
    if cabecalho[:4] == b"RIFF" and cabecalho[8:12] == b"WEBP":
        return "webp"
    if cabecalho[4:8] == b"ftyp" and cabecalho[8:12] in (b"heic", b"heix", b"mif1", b"msf1", b"hevc"):
        return "heic"
    return None


MIME_POR_EXTENSAO = {
    "png": "image/png",
    "jpg": "image/jpeg",
    "webp": "image/webp",
    "gif": "image/gif",
}


def salvar_upload_no_banco(conn, url_relativa, tipo, dados_bytes):
    """Persiste os bytes da imagem na tabela uploads_binarios para não sumir em servidores cloud (ex.: Render Free)."""
    mime = MIME_POR_EXTENSAO.get(tipo, "application/octet-stream")
    conn.execute(
        "INSERT INTO uploads_binarios (caminho, mime_type, dados) VALUES (?, ?, ?) ON CONFLICT(caminho) DO UPDATE SET mime_type = excluded.mime_type, dados = excluded.dados",
        (url_relativa, mime, sqlite3.Binary(dados_bytes)),
    )


def remover_upload_se_orfao(conn, url):
    """Apaga o arquivo local e do banco se nenhum presente ou foto da galeria o utiliza mais."""
    if not url:
        return
    em_uso_pres = conn.execute("SELECT 1 FROM presentes WHERE imagem_url = ? LIMIT 1", (url,)).fetchone()
    em_uso_foto = conn.execute("SELECT 1 FROM fotos WHERE imagem_url = ? LIMIT 1", (url,)).fetchone()
    if not em_uso_pres and not em_uso_foto:
        conn.execute("DELETE FROM uploads_binarios WHERE caminho = ?", (url,))
        caminho = caminho_upload_local(url)
        if caminho and os.path.isfile(caminho):
            try:
                os.remove(caminho)
            except OSError:
                pass


def limpar_uploads_orfaos(conn, idade_minima_horas=24):
    """Remove uploads antigos que não estão vinculados a nenhum presente (ex.: modal cancelado)."""
    usados = {r["imagem_url"] for r in conn.execute("SELECT imagem_url FROM presentes WHERE imagem_url LIKE ?", (UPLOAD_URL_PREFIX + "%",))}
    limite = time.time() - idade_minima_horas * 3600
    for nome in os.listdir(UPLOAD_FOLDER):
        if not RE_ARQUIVO_UPLOAD.match(nome):
            continue
        if UPLOAD_URL_PREFIX + nome in usados:
            continue
        caminho = os.path.join(UPLOAD_FOLDER, nome)
        try:
            if os.path.getmtime(caminho) < limite:
                os.remove(caminho)
        except OSError:
            pass


# =========================================================
# BANCO DE DADOS (SQLite local OU PostgreSQL na nuvem via DATABASE_URL)
# =========================================================
DATABASE_URL = (os.environ.get("DATABASE_URL") or "").strip()
if DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = "postgresql://" + DATABASE_URL[len("postgres://"):]
USING_POSTGRES = DATABASE_URL.startswith(("postgresql://", "postgres://"))


def _traduzir_sql_postgres(sql, tem_params=True):
    """Converte automaticamente queries SQLite para PostgreSQL mantendo compatibilidade 100%."""
    s = sql.strip()
    s = re.sub(
        r"strftime\(\s*'%d/%m/%Y %H:%M'\s*,\s*([a-zA-Z0-9_.]+)\s*(?:,\s*'localtime'\s*)?\)",
        r"to_char(\1, 'DD/MM/YYYY HH24:MI')",
        s,
        flags=re.I,
    )
    s = re.sub(r"INTEGER\s+PRIMARY\s+KEY\s+AUTOINCREMENT", "SERIAL PRIMARY KEY", s, flags=re.I)
    s = re.sub(r"\bDATETIME\b", "TIMESTAMP", s, flags=re.I)
    s = re.sub(r"\bBLOB\b", "BYTEA", s, flags=re.I)
    s = re.sub(r"\bCOLLATE\s+NOCASE\b", "", s, flags=re.I)
    if tem_params:
        # Escapa % literais (ex.: LIKE 'cfg_%') antes de trocar ? por %s
        s = s.replace("%", "%%").replace("?", "%s")
    return s


class _PgCursorWrapper:
    def __init__(self, cur, lastrowid=None):
        self._cur = cur
        self.lastrowid = lastrowid

    @property
    def rowcount(self):
        return self._cur.rowcount

    def fetchone(self):
        return self._cur.fetchone()

    def fetchall(self):
        return self._cur.fetchall()

    def __iter__(self):
        return iter(self._cur)


class _PgConnectionWrapper:
    """Emula a interface do sqlite3.Connection sobre psycopg2 (RealDictCursor)."""

    def __init__(self, raw_conn):
        import psycopg2.extras

        self._conn = raw_conn
        self._cursor_factory = psycopg2.extras.RealDictCursor

    def execute(self, sql, params=None):
        tem_params = bool(params)
        s = _traduzir_sql_postgres(sql, tem_params=tem_params)
        cur = self._conn.cursor(cursor_factory=self._cursor_factory)
        eh_insert = bool(re.match(r"^\s*INSERT\s+INTO\s+(confirmacoes|acompanhantes|presentes|padrinhos|padrinhos_mensagens|fotos|recados)\b", s, re.I))
        if eh_insert and "RETURNING" not in s.upper():
            s = s.rstrip().rstrip(";") + " RETURNING id"
            if tem_params:
                cur.execute(s, tuple(params))
            else:
                cur.execute(s)
            row = cur.fetchone()
            last_id = row["id"] if row and "id" in row else None
            return _PgCursorWrapper(cur, lastrowid=last_id)
        if tem_params:
            cur.execute(s, tuple(params))
        else:
            cur.execute(s)
        return _PgCursorWrapper(cur)

    def executemany(self, sql, seq_of_params):
        s = _traduzir_sql_postgres(sql, tem_params=True)
        cur = self._conn.cursor(cursor_factory=self._cursor_factory)
        for p in seq_of_params:
            cur.execute(s, tuple(p))
        return _PgCursorWrapper(cur)

    def executescript(self, script):
        # Remove comentários de linha antes de dividir por ';'
        linhas = [ln for ln in script.splitlines() if not ln.strip().startswith("--")]
        limpo = "\n".join(linhas)
        cur = self._conn.cursor()
        for stmt in limpo.split(";"):
            st = stmt.strip()
            if st:
                cur.execute(_traduzir_sql_postgres(st, tem_params=False))

    def commit(self):
        self._conn.commit()

    def rollback(self):
        self._conn.rollback()

    def close(self):
        self._conn.close()


def get_db():
    if USING_POSTGRES:
        import psycopg2

        raw = psycopg2.connect(DATABASE_URL, connect_timeout=10)
        return _PgConnectionWrapper(raw)
    conn = sqlite3.connect(DB_PATH, timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("PRAGMA synchronous = NORMAL")
    return conn


class conexao:
    """Context manager que faz commit/rollback E fecha a conexão (sqlite3 sozinho não fecha)."""

    def __enter__(self):
        self.conn = get_db()
        return self.conn

    def __exit__(self, exc_type, exc, tb):
        try:
            if exc_type is None:
                self.conn.commit()
            else:
                self.conn.rollback()
        finally:
            self.conn.close()
        return False


def _garantir_coluna(conn, tabela, coluna, definicao):
    if USING_POSTGRES:
        defn_pg = _traduzir_sql_postgres(definicao, tem_params=False)
        conn.execute(f"ALTER TABLE {tabela} ADD COLUMN IF NOT EXISTS {coluna} {defn_pg}")
        return
    colunas = [row["name"] for row in conn.execute(f"PRAGMA table_info({tabela})").fetchall()]
    if colunas and coluna not in colunas:
        conn.execute(f"ALTER TABLE {tabela} ADD COLUMN {coluna} {definicao}")


SEED_PRESENTES = [
    ("Jogo de Panelas Inox", "Para garantir que os noivos não vivam só de delivery.", 450.00),
    ("Cota Lua de Mel - Jantar Romântico", "Um jantar inesquecível na nossa primeira viagem como casados.", 280.00),
    ("Cafeteira Espresso", "Combustível oficial para as manhãs da nossa nova casa.", 620.00),
]


def carregar_config_casamento(conn=None):
    """Carrega CONFIG_CASAMENTO combinando padrões do .env com alterações salvas no painel ADM."""
    cfg = dict(DEFAULT_CONFIG_CASAMENTO)
    fechar = False
    if conn is None:
        conn = get_db()
        fechar = True
    try:
        rows = conn.execute("SELECT chave, valor FROM app_meta WHERE chave LIKE 'cfg_%'").fetchall()
        for r in rows:
            k = r["chave"][4:]
            if k in CONFIG_META_KEYS:
                if k == "fotos_casamento_liberadas":
                    cfg[k] = r["valor"] == "1"
                else:
                    cfg[k] = r["valor"]
    finally:
        if fechar:
            conn.close()

    # Normaliza sempre o WhatsApp de destino para 55 + DDD + número (apenas dígitos)
    try:
        wa_digits, wa_fmt = normalizar_whatsapp_destino(cfg.get("whatsapp_noivos"))
        cfg["whatsapp_noivos"] = wa_digits
        cfg["whatsapp_formatado"] = wa_fmt
    except ErroValidacao:
        apenas_digitos = re.sub(r"\D", "", str(cfg.get("whatsapp_noivos") or ""))
        if len(apenas_digitos) in (10, 11) and not apenas_digitos.startswith("55"):
            apenas_digitos = "55" + apenas_digitos
        cfg["whatsapp_noivos"] = apenas_digitos
        cfg["whatsapp_formatado"] = apenas_digitos

    cfg["maps_embed_base"] = cfg.get("maps_embed_url") or ""
    cfg["maps_embed_url"] = extrair_maps_embed_url(
        cfg.get("maps_embed_url"), cfg.get("endereco", ""), cfg.get("local", "")
    )
    CONFIG_CASAMENTO.clear()
    CONFIG_CASAMENTO.update(cfg)
    return CONFIG_CASAMENTO


def salvar_config_casamento(conn, novos_dados):
    for k, v in novos_dados.items():
        if k not in CONFIG_META_KEYS:
            continue
        val_str = ("1" if v else "0") if k == "fotos_casamento_liberadas" else str(v or "").strip()
        conn.execute(
            "INSERT INTO app_meta (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor",
            (f"cfg_{k}", val_str),
        )


def init_db():
    with conexao() as conn:
        if os.path.exists(SCHEMA_PATH):
            with open(SCHEMA_PATH, "r", encoding="utf-8") as f:
                conn.executescript(f.read())

        # Migrações incrementais para bancos já existentes
        _garantir_coluna(conn, "acompanhantes", "idade", "INTEGER DEFAULT NULL")
        _garantir_coluna(conn, "confirmacoes", "telefone_digitos", "TEXT NOT NULL DEFAULT ''")
        _garantir_coluna(conn, "confirmacoes", "atualizado_em", "TEXT NOT NULL DEFAULT ''")
        _garantir_coluna(conn, "confirmacoes", "validado", "INTEGER NOT NULL DEFAULT 0")
        _garantir_coluna(conn, "confirmacoes", "status_aprovacao", "TEXT NOT NULL DEFAULT 'pendente'")
        _garantir_coluna(conn, "confirmacoes", "card_fechado", "INTEGER NOT NULL DEFAULT 0")
        _garantir_coluna(conn, "presentes", "cliques_loja", "INTEGER NOT NULL DEFAULT 0")
        _garantir_coluna(conn, "recados", "telefone", "TEXT NOT NULL DEFAULT ''")
        _garantir_coluna(conn, "padrinhos", "telefone", "TEXT NOT NULL DEFAULT ''")

        conn.execute(
            "UPDATE confirmacoes SET status_aprovacao = 'aprovado' WHERE validado = 1 AND (status_aprovacao = '' OR status_aprovacao = 'pendente')"
        )

        for row in conn.execute("SELECT id, telefone FROM confirmacoes WHERE telefone_digitos = ''").fetchall():
            try:
                digitos, _ = normalizar_telefone(row["telefone"])
            except ErroValidacao:
                digitos = re.sub(r"\D", "", row["telefone"] or "")
            conn.execute("UPDATE confirmacoes SET telefone_digitos = ? WHERE id = ?", (digitos, row["id"]))

        conn.execute("CREATE INDEX IF NOT EXISTS ix_confirmacoes_telefone ON confirmacoes(telefone_digitos)")
        conn.execute("CREATE INDEX IF NOT EXISTS ix_acompanhantes_confirmacao ON acompanhantes(confirmacao_id)")
        conn.execute("CREATE INDEX IF NOT EXISTS ix_fotos_categoria ON fotos(categoria)")
        conn.execute("CREATE INDEX IF NOT EXISTS ix_recados_status ON recados(status)")
        try:
            conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS ux_padrinhos_usuario_nocase ON padrinhos(usuario COLLATE NOCASE)")
        except sqlite3.IntegrityError:
            app.logger.warning("Há usuários de padrinhos duplicados (maiúsculas/minúsculas). Corrija pelo painel.")

        # Carga inicial executada UMA única vez (não ressuscita presentes excluídos)
        ja_semeado = conn.execute("SELECT 1 FROM app_meta WHERE chave = 'seed_v1'").fetchone()
        if not ja_semeado:
            vazio = not conn.execute("SELECT 1 FROM presentes LIMIT 1").fetchone()
            if vazio:
                conn.executemany(
                    "INSERT INTO presentes (nome, descricao, valor, imagem_url, status) VALUES (?, ?, ?, '', 'disponivel')",
                    SEED_PRESENTES,
                )
            conn.execute("INSERT INTO app_meta (chave, valor) VALUES ('seed_v1', ?)", (datetime.now().isoformat(),))

        limpar_uploads_orfaos(conn)
        carregar_config_casamento(conn)


def avisos_seguranca():
    avisos = []
    if ADMIN_USANDO_SENHA_PADRAO:
        avisos.append("O painel ADM está usando a senha padrão (123456). Defina ADMIN_PASSWORD no arquivo .env.")
    return avisos


# =========================================================
# PROTEÇÃO CONTRA FORÇA BRUTA NOS LOGINS
# =========================================================
LIMITE_TENTATIVAS = 5
JANELA_TENTATIVAS_SEG = 5 * 60
_tentativas_login = defaultdict(deque)


def _chave_tentativa(escopo, identificador=""):
    ip = (
        request.headers.get("CF-Connecting-IP")
        or (request.headers.get("X-Forwarded-For") or "").split(",")[0].strip()
        or request.remote_addr
        or "-"
    )
    sufixo = f":{identificador.lower()}" if identificador else ""
    return f"{escopo}:{ip}{sufixo}"


def login_bloqueado(escopo, identificador=""):
    fila = _tentativas_login[_chave_tentativa(escopo, identificador)]
    agora = time.time()
    while fila and agora - fila[0] > JANELA_TENTATIVAS_SEG:
        fila.popleft()
    return len(fila) >= LIMITE_TENTATIVAS


def registrar_falha_login(escopo, identificador=""):
    _tentativas_login[_chave_tentativa(escopo, identificador)].append(time.time())


def limpar_falhas_login(escopo, identificador=""):
    _tentativas_login.pop(_chave_tentativa(escopo, identificador), None)


# =========================================================
# HELPERS, FILTROS E DECORATORS
# =========================================================
@app.template_filter("moeda_brl")
def moeda_brl(valor):
    try:
        v = float(valor or 0)
    except (ValueError, TypeError):
        v = 0.0
    return f"R$ {v:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


def obter_status_acesso_convidado():
    """
    Verifica em tempo real no banco se o convidado logado na sessão (por telefone)
    já teve sua confirmação APROVADA pelos noivos (ou se o administrador está logado).
    """
    if session.get("admin_logado"):
        return {"logado": True, "aprovado": True, "status": "aprovado", "conf": None}

    conv = session.get("convidado")
    if not isinstance(conv, dict) or not conv.get("telefone_digitos"):
        return {"logado": False, "aprovado": False, "status": "nao_identificado", "conf": None}

    with conexao() as conn:
        conf = buscar_confirmacao_por_telefone(conn, conv["telefone_digitos"])
    if not conf:
        return {"logado": True, "aprovado": False, "status": "sem_pedido", "conf": None}

    st = (conf["status_aprovacao"] or ("aprovado" if conf["validado"] else "pendente")).lower()
    return {
        "logado": True,
        "aprovado": st == "aprovado",
        "status": st,
        "conf": dict(conf),
    }


def convidado_aprovado_required(f):
    """Bloqueia abas internas do site até que o Nome + Telefone da pessoa seja aprovado pelos noivos."""

    @wraps(f)
    def decorated(*args, **kwargs):
        acesso = obter_status_acesso_convidado()
        if not acesso["aprovado"]:
            if request.path.startswith("/api/"):
                return jsonify({"erro": "Acesso liberado somente após a aprovação do seu nome e telefone pelos noivos."}), 403
            if acesso["logado"]:
                return redirect(url_for("confirmacao", aviso="aguardando_aprovacao"))
            return redirect(url_for("index", aviso="login_necessario"))
        return f(*args, **kwargs)

    return decorated


@app.context_processor
def inject_globals():
    carregar_config_casamento()
    try:
        css_ver = int(os.path.getmtime(os.path.join(BASE_DIR, "static", "css", "style.css")))
    except OSError:
        css_ver = 1
    acesso = obter_status_acesso_convidado()
    # A localização e as demais abas só ficam liberadas se o convidado estiver APROVADO pelos noivos
    acesso_liberado = bool(acesso["aprovado"])
    local_liberado = acesso_liberado and bool(session.get("local_liberado", True))
    return {
        "config_casamento": CONFIG_CASAMENTO,
        "acesso_convidado": acesso,
        "acesso_liberado": acesso_liberado,
        "local_liberado": local_liberado,
        "fallback_gift_svg": FALLBACK_IMG_URL,
        "asset_v": css_ver,
    }


def admin_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        if not session.get("admin_logado"):
            if request.path.startswith("/api/"):
                return jsonify({"erro": "Sessão do painel expirada. Faça login novamente."}), 401
            return redirect(url_for("admin_login"))
        return f(*args, **kwargs)

    return decorated


def padrinho_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        padrinho_id = session.get("padrinho_id")
        existe = False
        if padrinho_id:
            with conexao() as conn:
                existe = bool(conn.execute("SELECT 1 FROM padrinhos WHERE id = ?", (padrinho_id,)).fetchone())
        if not existe:
            session.pop("padrinho_id", None)
            if request.path.startswith("/api/"):
                return jsonify({"erro": "Faça login na área dos padrinhos."}), 401
            return redirect(url_for("padrinhos_login"))
        return f(*args, **kwargs)

    return decorated


def erro_json(mensagem, status=400):
    return jsonify({"erro": mensagem}), status


@app.errorhandler(404)
def pagina_nao_encontrada(_e):
    if request.path.startswith("/api/"):
        return erro_json("Rota não encontrada.", 404)
    return redirect(url_for("index"))


@app.errorhandler(RequestEntityTooLarge)
def arquivo_grande_demais(_e):
    msg = f"Arquivo muito grande. O limite é {MAX_UPLOAD_MB} MB."
    if request.path.startswith("/api/"):
        return erro_json(msg, 413)
    return msg, 413


@app.errorhandler(ErroValidacao)
def erro_validacao_handler(e):
    if request.path.startswith("/api/"):
        return erro_json(str(e), 400)
    return str(e), 400


def preparar_presente(row):
    """Converte a linha do banco em dict pronto para template/JSON (imagem e loja resolvidas)."""
    item = dict(row)
    item["imagem_src"] = resolver_imagem_exibicao(item.get("imagem_url"))
    try:
        link = normalizar_link_loja(item.get("link_externo"))
    except ErroValidacao:
        link = ""
    item["link_valido"] = bool(link)
    item["loja_url"] = url_for("presente_loja", presente_id=item["id"]) if link else ""
    return item


def buscar_confirmacao_por_telefone(conn, digitos):
    return conn.execute(
        "SELECT * FROM confirmacoes WHERE telefone_digitos = ? ORDER BY id DESC LIMIT 1", (digitos,)
    ).fetchone()


def preparar_foto(row):
    item = dict(row)
    item["imagem_src"] = resolver_imagem_exibicao(item.get("imagem_url"))
    return item


def montar_link_whatsapp_convidado(conf, acompanhantes, cfg, status_aprovacao="aprovado"):
    """
    Gera a mensagem e o link oficial https://wa.me/55DDDNUMERO?text=... para os noivos
    enviarem o retorno ao número do convidado informando apenas os nomes aprovados
    (ou informando caso o pedido tenha sido recusado).
    """
    digitos = re.sub(r"\D", "", str(conf["telefone_digitos"] or conf["telefone"] or ""))
    if digitos.startswith("55") and len(digitos) in (12, 13):
        digitos = digitos[2:]
    wa_convidado = f"55{digitos}" if len(digitos) in (10, 11) else ""

    if status_aprovacao == "recusado":
        linhas = [
            f"Olá, {conf['nome']}! Aqui são os noivos ({cfg['noivos']}).",
            "Recebemos sua solicitação no site do nosso casamento, mas infelizmente nossa lista de convidados já está encerrada/limitada e não conseguiremos incluir novos acessos.",
            "Agradecemos de coração pela compreensão e pelo carinho!",
        ]
    else:
        nomes_liberados = [f"- {conf['nome']} (Titular)"]
        for a in acompanhantes:
            detalhe_idade = ""
            if a["faixa_etaria"] == "Criança" and a.get("idade") is not None:
                detalhe_idade = f" ({a['idade']} {'ano' if int(a['idade']) == 1 else 'anos'})"
            nomes_liberados.append(f"- {a['nome']}{detalhe_idade}")

        linhas = [
            f"Olá, {conf['nome']}! Aqui são os noivos ({cfg['noivos']})!",
            "Sua confirmação de presença foi *aprovada* em nossa lista de convidados!",
            "",
            "*Nomes confirmados e liberados para a festa:*",
            *nomes_liberados,
            "",
            f"Data: {cfg['data_exibicao']} às {cfg['horario_exibicao']}",
            f"Local: {cfg['local']} — {cfg['endereco']}",
            "Nos vemos no nosso grande dia!",
        ]

    mensagem = "\n".join(linhas)
    url = f"https://wa.me/{wa_convidado}?text={quote(mensagem)}" if wa_convidado else ""
    return mensagem, url


def montar_resumo_admin():
    with conexao() as conn:
        cfg = dict(carregar_config_casamento(conn))
        confirmacoes = conn.execute("SELECT * FROM confirmacoes ORDER BY id DESC").fetchall()
        acompanhantes = conn.execute("SELECT * FROM acompanhantes ORDER BY id ASC").fetchall()
        presentes = [preparar_presente(r) for r in conn.execute("SELECT * FROM presentes ORDER BY id DESC").fetchall()]
        padrinhos_rows = conn.execute("SELECT * FROM padrinhos ORDER BY nome COLLATE NOCASE ASC").fetchall()
        fotos_rows = [
            preparar_foto(r)
            for r in conn.execute(
                "SELECT id, categoria, imagem_url, legenda, autor, strftime('%d/%m/%Y %H:%M', criado_em, 'localtime') AS criado_em FROM fotos ORDER BY id DESC"
            ).fetchall()
        ]
        recados_rows = [
            dict(r)
            for r in conn.execute(
                "SELECT id, nome, telefone, mensagem, status, strftime('%d/%m/%Y %H:%M', criado_em, 'localtime') AS criado_em FROM recados ORDER BY id DESC"
            ).fetchall()
        ]

    acomp_por_conf = {}
    for a in acompanhantes:
        acomp_por_conf.setdefault(a["confirmacao_id"], []).append(dict(a))

    contagem_telefone = defaultdict(int)
    for c in confirmacoes:
        if c["telefone_digitos"]:
            contagem_telefone[c["telefone_digitos"]] += 1

    # Mapeia nomes cadastrados como Padrinhos (incluindo casais separados por & / - / e)
    padrinhos_por_nome = {}
    for p_row in padrinhos_rows:
        n_completo = (p_row["nome"] or "").strip()
        if not n_completo:
            continue
        padrinhos_por_nome[n_completo.lower()] = p_row["papel"] or "Padrinho"
        for parte in re.split(r"\s+(?:&|-|e)\s+", n_completo, flags=re.I):
            pt = parte.strip().lower()
            if len(pt) >= 2 and pt not in padrinhos_por_nome:
                padrinhos_por_nome[pt] = p_row["papel"] or "Padrinho"

    def _verificar_eh_padrinho(nome_pessoa, parentesco_pessoa=""):
        nm = (nome_pessoa or "").strip().lower()
        if nm in padrinhos_por_nome:
            return True, padrinhos_por_nome[nm]
        par = (parentesco_pessoa or "").strip().lower()
        if "padrinho" in par or "madrinha" in par:
            return True, parentesco_pessoa
        return False, ""

    # Numeração sequencial por ordem de adição na lista (do primeiro adicionado #1 em diante)
    num_titular_por_id = {}
    num_acomp_por_id = {}
    contador_seq = 0
    for c_asc in sorted(confirmacoes, key=lambda x: x["id"]):
        contador_seq += 1
        num_titular_por_id[c_asc["id"]] = contador_seq
        for a_asc in sorted(acomp_por_conf.get(c_asc["id"], []), key=lambda x: x["id"]):
            contador_seq += 1
            num_acomp_por_id[a_asc["id"]] = contador_seq
            a_asc["numero_convidado"] = contador_seq
            eh_pad_ac, papel_pad_ac = _verificar_eh_padrinho(a_asc["nome"], a_asc.get("parentesco", ""))
            a_asc["eh_padrinho"] = eh_pad_ac
            a_asc["papel_padrinho"] = papel_pad_ac

    pessoas = []
    confirmacoes_lista = []
    total_adultos = 0
    total_criancas = 0
    total_validados = 0
    total_pendentes = 0
    total_recusados = 0

    for c in confirmacoes:
        duplicado = contagem_telefone.get(c["telefone_digitos"], 0) > 1
        status_aprov = (c["status_aprovacao"] or ("aprovado" if c["validado"] else "pendente")).lower()
        validado = status_aprov == "aprovado"
        if status_aprov == "aprovado":
            total_validados += 1
        elif status_aprov == "recusado":
            total_recusados += 1
        else:
            total_pendentes += 1

        acomps_deste = acomp_por_conf.get(c["id"], [])
        msg_retorno, url_retorno = montar_link_whatsapp_convidado(c, acomps_deste, cfg, status_aprov)

        if status_aprov != "recusado":
            total_adultos += 1
            for a in acomps_deste:
                if a["faixa_etaria"] == "Criança":
                    total_criancas += 1
                else:
                    total_adultos += 1

        num_tit = num_titular_por_id.get(c["id"], 0)
        eh_pad_tit, papel_pad_tit = _verificar_eh_padrinho(c["nome"], "Titular")
        confirmacoes_lista.append(
            {
                "id": c["id"],
                "numero_convidado": num_tit,
                "eh_padrinho": eh_pad_tit,
                "papel_padrinho": papel_pad_tit,
                "nome": c["nome"],
                "telefone": c["telefone"],
                "email": c["email"],
                "observacoes": c["observacoes"],
                "validado": validado,
                "status_aprovacao": status_aprov,
                "card_fechado": bool(c["card_fechado"]) if "card_fechado" in c.keys() else False,
                "duplicado": duplicado,
                "confirmado_em": c["criado_em"],
                "atualizado_em": c["atualizado_em"],
                "acompanhantes": acomps_deste,
                "whatsapp_retorno_msg": msg_retorno,
                "whatsapp_retorno_url": url_retorno,
            }
        )
        pessoas.append(
            {
                "registro_id": c["id"],
                "acompanhante_id": None,
                "numero_convidado": num_tit,
                "nome": c["nome"],
                "tipo": "Padrinho" if eh_pad_tit else "Titular",
                "tipo_base": "Titular",
                "eh_padrinho": eh_pad_tit,
                "papel_padrinho": papel_pad_tit,
                "parentesco": "Titular",
                "vinculado_a": "-",
                "faixa_etaria": "Adulto",
                "idade": None,
                "telefone": c["telefone"],
                "email": c["email"],
                "observacoes": c["observacoes"],
                "duplicado": duplicado,
                "validado": validado,
                "status_aprovacao": status_aprov,
                "whatsapp_retorno_url": url_retorno,
                "confirmado_em": c["criado_em"],
                "atualizado_em": c["atualizado_em"],
            }
        )
        for a in acomps_deste:
            eh_pad_a = bool(a.get("eh_padrinho"))
            pessoas.append(
                {
                    "registro_id": c["id"],
                    "acompanhante_id": a["id"],
                    "numero_convidado": num_acomp_por_id.get(a["id"], 0),
                    "nome": a["nome"],
                    "tipo": "Padrinho" if eh_pad_a else "Acompanhante",
                    "tipo_base": "Acompanhante",
                    "eh_padrinho": eh_pad_a,
                    "papel_padrinho": a.get("papel_padrinho", ""),
                    "parentesco": a["parentesco"],
                    "vinculado_a": c["nome"],
                    "faixa_etaria": a["faixa_etaria"],
                    "idade": a["idade"],
                    "telefone": c["telefone"],
                    "email": c["email"],
                    "observacoes": c["observacoes"],
                    "duplicado": duplicado,
                    "validado": validado,
                    "status_aprovacao": status_aprov,
                    "whatsapp_retorno_url": url_retorno,
                    "confirmado_em": c["criado_em"],
                    "atualizado_em": c["atualizado_em"],
                }
            )

    padrinhos = []
    for p in padrinhos_rows:
        try:
            chk = json.loads(p["checklist_json"] or "{}")
        except json.JSONDecodeError:
            chk = {}
        padrinhos.append(
            {
                "id": p["id"],
                "nome": p["nome"],
                "papel": p["papel"],
                "par_nome": p["par_nome"],
                "telefone": (p["telefone"] if "telefone" in p.keys() else "") or "",
                "usuario": p["usuario"],
                "observacao": p["observacao"],
                "checklist": {k: bool(chk.get(k)) for k in CHECKLIST_CHAVES},
                "ultimo_acesso": p["ultimo_acesso"],
            }
        )

    disp = sum(1 for item in presentes if item["status"] == "disponivel")
    esc = len(presentes) - disp
    fotos_casal = [f for f in fotos_rows if f["categoria"] == "casal"]
    fotos_casamento = [f for f in fotos_rows if f["categoria"] == "casamento"]
    recados_ativos = sum(1 for r in recados_rows if r["status"] == "ativo")
    recados_arquivados = len(recados_rows) - recados_ativos

    return {
        "stats": {
            "total_pessoas": total_adultos + total_criancas,
            "total_adultos": total_adultos,
            "total_criancas": total_criancas,
            "total_confirmacoes": len(confirmacoes_lista),
            "confirmacoes_validadas": total_validados,
            "confirmacoes_pendentes": total_pendentes,
            "confirmacoes_recusadas": total_recusados,
            "presentes_disponiveis": disp,
            "presentes_escolhidos": esc,
            "confirmacoes_duplicadas": sum(1 for v in contagem_telefone.values() if v > 1),
            "total_fotos_casal": len(fotos_casal),
            "total_fotos_casamento": len(fotos_casamento),
            "recados_ativos": recados_ativos,
            "recados_arquivados": recados_arquivados,
        },
        "config": cfg,
        "pessoas": pessoas,
        "confirmacoes": confirmacoes_lista,
        "presentes": presentes,
        "padrinhos": padrinhos,
        "fotos": fotos_rows,
        "recados": recados_rows,
    }


# =========================================================
# ROTAS PÚBLICAS (CONVITE, CONFIRMAÇÃO E PRESENTES)
# =========================================================
@app.route("/static/uploads/<categoria>/<nome>")
def servir_upload(categoria, nome):
    """Serve imagens enviadas a partir do disco local ou da tabela uploads_binarios (para nuvem como Render Free)."""
    if categoria not in ("presentes", "fotos") or not RE_ARQUIVO_UPLOAD.match(nome):
        return redirect(FALLBACK_IMG_URL)
    pasta = UPLOAD_FOLDER if categoria == "presentes" else FOTOS_UPLOAD_FOLDER
    caminho_disco = os.path.join(pasta, nome)
    if os.path.isfile(caminho_disco):
        return send_from_directory(pasta, nome, max_age=86400)
    url_relativa = f"/static/uploads/{categoria}/{nome}"
    with conexao() as conn:
        row = conn.execute("SELECT mime_type, dados FROM uploads_binarios WHERE caminho = ?", (url_relativa,)).fetchone()
    if not row:
        return redirect(FALLBACK_IMG_URL)
    dados_bytes = bytes(row["dados"])
    try:
        with open(caminho_disco, "wb") as f_out:
            f_out.write(dados_bytes)
    except OSError:
        pass
    resp = Response(dados_bytes, mimetype=row["mime_type"])
    resp.headers["Cache-Control"] = "public, max-age=86400"
    return resp


@app.route("/convite")
def index():
    return render_template("index.html", convidado=session.get("convidado"))


@app.route("/")
@app.route("/convite-casamento")
@app.route("/convite-casamento/")
@app.route("/save-the-date-2027")
@app.route("/save-the-date-2027/")
@app.route("/save-the-date-2027/convite-casamento")
@app.route("/save-the-date-2027/convite-casamento/")
def raiz_redirect():
    return redirect(url_for("index"))


@app.route("/api/confirmar-leitura", methods=["POST"])
def api_confirmar_leitura():
    acesso = obter_status_acesso_convidado()
    if not acesso["aprovado"]:
        return erro_json(
            "A localização e o acesso completo ao site são liberados somente após você identificar seu nome e telefone abaixo e os noivos aprovarem sua presença.",
            403,
        )
    carregar_config_casamento()
    session["local_liberado"] = True
    return jsonify(
        {
            "ok": True,
            "local": CONFIG_CASAMENTO["local"],
            "endereco": CONFIG_CASAMENTO["endereco"],
            "referencia": CONFIG_CASAMENTO["referencia"],
            "maps_url": CONFIG_CASAMENTO["maps_url"],
            "waze_url": CONFIG_CASAMENTO["waze_url"],
            "maps_embed_url": CONFIG_CASAMENTO.get("maps_embed_url", ""),
        }
    )


@app.route("/iniciar-confirmacao", methods=["POST"])
def iniciar_confirmacao():
    bruto = {
        "nome": request.form.get("nome", ""),
        "telefone": request.form.get("telefone", ""),
        "email": request.form.get("email", ""),
    }
    try:
        nome = validar_nome(bruto["nome"], "Nome completo", exigir_sobrenome=True, min_len=3)
        digitos, telefone = normalizar_telefone(bruto["telefone"])
        email = validar_email(bruto["email"])
    except ErroValidacao as e:
        return render_template("index.html", erro=str(e), convidado=bruto), 400

    with conexao() as conn:
        conf = buscar_confirmacao_por_telefone(conn, digitos)
    st_aprov = (conf["status_aprovacao"] or ("aprovado" if conf["validado"] else "pendente")).lower() if conf else ""
    ja_aprovado = st_aprov == "aprovado"

    session.permanent = True
    session["convidado"] = {"nome": nome, "telefone": telefone, "telefone_digitos": digitos, "email": email}
    if ja_aprovado:
        session["local_liberado"] = True
    return redirect(url_for("confirmacao"))


@app.route("/confirmação")
@app.route("/confirmacao")
def confirmacao():
    convidado = session.get("convidado")
    if not convidado or not convidado.get("telefone_digitos"):
        session.pop("convidado", None)
        return redirect(url_for("index"))

    existente = None
    with conexao() as conn:
        conf = buscar_confirmacao_por_telefone(conn, convidado["telefone_digitos"])
        if conf:
            acomps = conn.execute(
                "SELECT nome, parentesco, faixa_etaria, idade FROM acompanhantes WHERE confirmacao_id = ? ORDER BY id",
                (conf["id"],),
            ).fetchall()
            existente = {
                "id": conf["id"],
                "nome": conf["nome"],
                "status_aprovacao": (conf["status_aprovacao"] or ("aprovado" if conf["validado"] else "pendente")).lower(),
                "confirmado_em": conf["criado_em"],
                "observacoes": conf["observacoes"] or "",
                "acompanhantes": [dict(a) for a in acomps],
            }
    return render_template("confirmacao.html", convidado=convidado, existente=existente)


def validar_parentesco(parentesco_bruto, parentesco_outro="", prefixo_erro="Parentesco"):
    """
    Aceita os parentescos padrão ou 'Outro' com especificação livre (ex.: Primo, Tia, Amigo).
    """
    p = limpar_texto(parentesco_bruto or "Outro", 60)
    outro = limpar_texto(parentesco_outro or "", 60)
    if p == "Outro":
        if outro:
            if len(outro) < 2:
                raise ErroValidacao(f"{prefixo_erro}: especifique o parentesco/vínculo (ex.: Primo, Tia, Amigo).")
            return outro
        return "Outro"
    if p in PARENTESCOS:
        return p
    if len(p) >= 2:
        return p
    raise ErroValidacao(f"{prefixo_erro}: parentesco inválido.")


def validar_acompanhantes(lista, nome_titular):
    if not isinstance(lista, list):
        raise ErroValidacao("Lista de acompanhantes inválida.")
    if len(lista) > MAX_ACOMPANHANTES:
        raise ErroValidacao(f"É possível informar no máximo {MAX_ACOMPANHANTES} acompanhantes por confirmação.")

    vistos = {nome_titular.lower()}
    limpos = []
    for i, acomp in enumerate(lista, start=1):
        if not isinstance(acomp, dict):
            raise ErroValidacao(f"Acompanhante #{i} inválido.")
        nome = validar_nome(acomp.get("nome"), f"Acompanhante #{i}", min_len=2)
        if nome.lower() in vistos:
            raise ErroValidacao(f"O nome \"{nome}\" foi informado mais de uma vez.")
        vistos.add(nome.lower())

        parentesco = validar_parentesco(
            acomp.get("parentesco"),
            acomp.get("parentesco_outro"),
            prefixo_erro=f"Acompanhante #{i}",
        )

        faixa = acomp.get("faixa_etaria") or "Adulto"
        if faixa not in FAIXAS_ETARIAS:
            raise ErroValidacao(f"Acompanhante #{i}: faixa etária inválida.")

        idade = None
        if faixa == "Criança":
            try:
                idade = int(acomp.get("idade"))
            except (TypeError, ValueError):
                raise ErroValidacao(f"Acompanhante #{i}: informe a idade da criança (0 a 17 anos).")
            if not 0 <= idade <= 17:
                raise ErroValidacao(f"Acompanhante #{i}: a idade da criança deve estar entre 0 e 17 anos.")

        limpos.append({"nome": nome, "parentesco": parentesco, "faixa_etaria": faixa, "idade": idade})
    return limpos


@app.route("/api/confirmar", methods=["POST"])
def api_confirmar():
    convidado = session.get("convidado")
    if not convidado or not convidado.get("telefone_digitos"):
        return erro_json("Sessão expirada. Volte ao convite e identifique-se novamente.", 401)

    dados = request.get_json(silent=True)
    if not isinstance(dados, dict):
        return erro_json("Dados da confirmação inválidos.")

    observacoes = limpar_texto_longo(dados.get("observacoes"), 500)
    acompanhantes = validar_acompanhantes(dados.get("acompanhantes") or [], convidado["nome"])
    agora = datetime.now().strftime("%d/%m/%Y %H:%M")

    with conexao() as conn:
        cfg = carregar_config_casamento(conn)
        existente = buscar_confirmacao_por_telefone(conn, convidado["telefone_digitos"])
        if existente:
            conf_id = existente["id"]
            conn.execute(
                "UPDATE confirmacoes SET nome = ?, telefone = ?, email = ?, observacoes = ?, validado = 0, status_aprovacao = 'pendente', card_fechado = 0, atualizado_em = ? WHERE id = ?",
                (convidado["nome"], convidado["telefone"], convidado.get("email", ""), observacoes, agora, conf_id),
            )
            conn.execute("DELETE FROM acompanhantes WHERE confirmacao_id = ?", (conf_id,))
        else:
            cur = conn.execute(
                "INSERT INTO confirmacoes (nome, telefone, telefone_digitos, email, observacoes, leitura_confirmada, validado, status_aprovacao, card_fechado) VALUES (?, ?, ?, ?, ?, 1, 0, 'pendente', 0)",
                (convidado["nome"], convidado["telefone"], convidado["telefone_digitos"], convidado.get("email", ""), observacoes),
            )
            conf_id = cur.lastrowid

        conn.executemany(
            "INSERT INTO acompanhantes (confirmacao_id, nome, parentesco, faixa_etaria, idade) VALUES (?, ?, ?, ?, ?)",
            [(conf_id, a["nome"], a["parentesco"], a["faixa_etaria"], a["idade"]) for a in acompanhantes],
        )

    # Não libera localização ainda (fica pendente até aprovação dos noivos)
    session["local_liberado"] = False

    titulo = "Atualizo minha solicitação de confirmação" if existente else "Solicito confirmação de presença"
    linhas = [
        f"Olá! {titulo} no casamento de {cfg['noivos']}!",
        f"Titular: {convidado['nome']} ({convidado['telefone']})",
    ]
    if acompanhantes:
        linhas.append("Acompanhantes solicitados:")
        for a in acompanhantes:
            detalhe_idade = ""
            if a["faixa_etaria"] == "Criança" and a["idade"] is not None:
                detalhe_idade = f", {a['idade']} {'ano' if a['idade'] == 1 else 'anos'}"
            linhas.append(f"- {a['nome']} ({a['parentesco']} - {a['faixa_etaria']}{detalhe_idade})")
    if observacoes:
        linhas.append(f"Observações: {observacoes}")
    linhas.append("\nAguardo a validação dos nomes na lista de convidados. Obrigado(a)!")

    mensagem_wa = "\n".join(linhas)
    wa_digits = re.sub(r"\D", "", str(cfg.get("whatsapp_noivos") or ""))
    if len(wa_digits) in (10, 11) and not wa_digits.startswith("55"):
        wa_digits = "55" + wa_digits
    whatsapp_url = f"https://wa.me/{wa_digits}?text={quote(mensagem_wa)}"

    return jsonify(
        {
            "ok": True,
            "atualizacao": bool(existente),
            "mensagem_whatsapp": mensagem_wa,
            "whatsapp_url": whatsapp_url,
            "redirect_url": url_for("presentes"),
        }
    )


@app.route("/presentes")
@convidado_aprovado_required
def presentes():
    with conexao() as conn:
        rows = conn.execute(
            "SELECT * FROM presentes ORDER BY CASE status WHEN 'disponivel' THEN 0 ELSE 1 END, id DESC"
        ).fetchall()
    itens = [preparar_presente(r) for r in rows]
    return render_template("presentes.html", presentes=itens, convidado=session.get("convidado"))


@app.route("/presentes/<int:presente_id>/loja")
@convidado_aprovado_required
def presente_loja(presente_id):
    """Redireciona o convidado para a página do produto na loja (link validado no servidor)."""
    with conexao() as conn:
        item = conn.execute("SELECT id, link_externo FROM presentes WHERE id = ?", (presente_id,)).fetchone()
        if not item:
            return redirect(url_for("presentes"))
        try:
            link = normalizar_link_loja(item["link_externo"])
        except ErroValidacao:
            link = ""
        if not link:
            return redirect(url_for("presentes"))
        conn.execute("UPDATE presentes SET cliques_loja = cliques_loja + 1 WHERE id = ?", (presente_id,))
    return redirect(link, code=302)


@app.route("/api/presentes/<int:presente_id>/reservar", methods=["POST"])
@convidado_aprovado_required
def api_reservar_presente(presente_id):
    dados = request.get_json(silent=True) or {}
    nome = validar_nome(dados.get("nome"), "Seu nome", min_len=3)
    agora = datetime.now().strftime("%d/%m/%Y %H:%M")

    with conexao() as conn:
        item = conn.execute("SELECT * FROM presentes WHERE id = ?", (presente_id,)).fetchone()
        if not item:
            return erro_json("Presente não encontrado.", 404)
        # UPDATE condicional evita que duas pessoas reservem o mesmo presente ao mesmo tempo
        cur = conn.execute(
            "UPDATE presentes SET status = 'presenteado', presenteado_por = ?, presenteado_em = ? WHERE id = ? AND status = 'disponivel'",
            (nome, agora, presente_id),
        )
        if cur.rowcount == 0:
            return erro_json("Poxa, alguém acabou de escolher este presente. Que tal outro?", 409)
        preparado = preparar_presente(item)

    return jsonify({"ok": True, "loja_url": preparado["loja_url"]})


# =========================================================
# NOSSA HISTÓRIA & GALERIA DE FOTOS (CASAL + DIA DO CASAMENTO)
# =========================================================
def _nome_convidado_sessao():
    conv = session.get("convidado")
    if isinstance(conv, dict) and conv.get("nome"):
        return conv["nome"]
    padrinho_id = session.get("padrinho_id")
    if padrinho_id:
        with conexao() as conn:
            row = conn.execute("SELECT nome FROM padrinhos WHERE id = ?", (padrinho_id,)).fetchone()
            if row:
                return row["nome"]
    return ""


@app.route("/fotos")
@app.route("/historia")
@convidado_aprovado_required
def fotos():
    with conexao() as conn:
        cfg = carregar_config_casamento(conn)
        rows = conn.execute(
            "SELECT id, categoria, imagem_url, legenda, autor, strftime('%d/%m/%Y %H:%M', criado_em, 'localtime') AS criado_em FROM fotos ORDER BY id DESC"
        ).fetchall()
    todas = [preparar_foto(r) for r in rows]
    fotos_casal = [f for f in todas if f["categoria"] == "casal"]
    fotos_casamento = [f for f in todas if f["categoria"] == "casamento"]
    return render_template(
        "fotos.html",
        fotos_casal=fotos_casal,
        fotos_casamento=fotos_casamento,
        fotos_casamento_liberadas=bool(cfg.get("fotos_casamento_liberadas")),
        nome_sugerido=_nome_convidado_sessao(),
    )


@app.route("/api/fotos/casamento", methods=["POST"])
@convidado_aprovado_required
def api_postar_foto_casamento():
    with conexao() as conn:
        cfg = carregar_config_casamento(conn)
        if not cfg.get("fotos_casamento_liberadas"):
            return erro_json("A postagem de fotos do dia do casamento ainda não foi liberada pelos noivos.", 403)

        autor_bruto = request.form.get("autor") or _nome_convidado_sessao() or ""
        autor = validar_nome(autor_bruto, "Seu nome", min_len=2)
        legenda = limpar_texto(request.form.get("legenda"), 200)

        arquivo = request.files.get("imagem")
        if not arquivo or not arquivo.filename:
            return erro_json("Escolha uma foto para enviar.")

        cabecalho = arquivo.stream.read(16)
        arquivo.stream.seek(0)
        tipo = detectar_tipo_imagem(cabecalho)
        if tipo == "heic":
            return erro_json("Fotos HEIC (iPhone) não abrem nos navegadores. Converta para JPG ou tire um print da foto.")
        if not tipo:
            return erro_json("Arquivo inválido. Envie uma imagem PNG, JPG, WEBP ou GIF.")

        nome_arquivo = f"{uuid.uuid4().hex}.{tipo}"
        caminho_completo = os.path.join(FOTOS_UPLOAD_FOLDER, nome_arquivo)
        dados_bytes = arquivo.stream.read()
        if not dados_bytes:
            return erro_json("O arquivo enviado está vazio.")
        with open(caminho_completo, "wb") as f_out:
            f_out.write(dados_bytes)

        url = FOTOS_URL_PREFIX + nome_arquivo
        salvar_upload_no_banco(conn, url, tipo, dados_bytes)
        cur = conn.execute(
            "INSERT INTO fotos (categoria, imagem_url, legenda, autor) VALUES ('casamento', ?, ?, ?)",
            (url, legenda, autor),
        )
        foto_id = cur.lastrowid

    return jsonify(
        {
            "ok": True,
            "foto": {
                "id": foto_id,
                "categoria": "casamento",
                "imagem_url": url,
                "imagem_src": url,
                "legenda": legenda,
                "autor": autor,
                "criado_em": datetime.now().strftime("%d/%m/%Y %H:%M"),
            },
        }
    )


# =========================================================
# MURAL DE RECADOS COM CARINHO (SEM EXPOR LISTA DE CONVIDADOS)
# =========================================================
@app.route("/recados")
@app.route("/mural")
@convidado_aprovado_required
def recados():
    with conexao() as conn:
        lista_recados = [
            dict(r)
            for r in conn.execute(
                "SELECT id, nome, mensagem, strftime('%d/%m/%Y %H:%M', criado_em, 'localtime') AS criado_em FROM recados WHERE status = 'ativo' ORDER BY id DESC"
            ).fetchall()
        ]

    conv = session.get("convidado") if isinstance(session.get("convidado"), dict) else {}
    return render_template(
        "recados.html",
        recados=lista_recados,
        nome_sugerido=_nome_convidado_sessao(),
        telefone_sugerido=conv.get("telefone", ""),
    )


@app.route("/api/recados/reconhecer", methods=["POST"])
def api_reconhecer_por_telefone():
    """Reconhece o nome do convidado somente se ele informar o próprio número de telefone/WhatsApp."""
    dados = request.get_json(silent=True) or {}
    try:
        digitos, formatado = normalizar_telefone(dados.get("telefone"))
    except ErroValidacao:
        return jsonify({"ok": False, "encontrado": False})

    with conexao() as conn:
        conf = buscar_confirmacao_por_telefone(conn, digitos)
    if conf:
        return jsonify({"ok": True, "encontrado": True, "nome": conf["nome"], "telefone": formatado})
    return jsonify({"ok": True, "encontrado": False, "telefone": formatado})


@app.route("/api/recados", methods=["POST"])
@convidado_aprovado_required
def api_criar_recado():
    dados = request.get_json(silent=True) or {}
    tel_bruto = (dados.get("telefone") or "").strip()
    digitos, tel_formatado = normalizar_telefone(tel_bruto)

    nome_bruto = (dados.get("nome") or "").strip()
    if not nome_bruto:
        with conexao() as conn:
            conf = buscar_confirmacao_por_telefone(conn, digitos)
            if conf:
                nome_bruto = conf["nome"]
    nome = validar_nome(nome_bruto or _nome_convidado_sessao(), "Seu nome", min_len=2)
    mensagem = limpar_texto_longo(dados.get("mensagem"), 500)
    if len(mensagem) < 3:
        return erro_json("Escreva uma frase ou mensagem de carinho para os noivos (mínimo 3 caracteres).")

    with conexao() as conn:
        cur = conn.execute(
            "INSERT INTO recados (nome, telefone, mensagem, status) VALUES (?, ?, ?, 'ativo')",
            (nome, tel_formatado, mensagem),
        )
        recado_id = cur.lastrowid

    return jsonify(
        {
            "ok": True,
            "recado": {
                "id": recado_id,
                "nome": nome,
                "mensagem": mensagem,
                "criado_em": datetime.now().strftime("%d/%m/%Y %H:%M"),
            },
        }
    )


# =========================================================
# ÁREA DOS PADRINHOS (LOGIN, PAINEL, CHECKLIST E MURAL)
# =========================================================
@app.route("/padrinhos/login", methods=["GET", "POST"])
def padrinhos_login():
    if session.get("padrinho_id"):
        return redirect(url_for("padrinhos_area"))

    erro = None
    usuario_digitado = ""
    if request.method == "POST":
        usuario_digitado = limpar_texto(request.form.get("usuario"), 100)
        usuario = usuario_digitado.lower()
        senha = request.form.get("senha", "")

        if login_bloqueado("padrinho", usuario):
            erro = "Muitas tentativas incorretas. Aguarde alguns minutos e tente novamente."
        elif not usuario or not senha:
            erro = "Informe usuário e senha."
        else:
            with conexao() as conn:
                padrinho = conn.execute("SELECT * FROM padrinhos WHERE LOWER(usuario) = ?", (usuario,)).fetchone()
                if padrinho and check_password_hash(padrinho["senha_hash"], senha):
                    limpar_falhas_login("padrinho", usuario)
                    session.permanent = True
                    session["padrinho_id"] = padrinho["id"]
                    session["local_liberado"] = True
                    agora = datetime.now().strftime("%d/%m/%Y %H:%M")
                    conn.execute("UPDATE padrinhos SET ultimo_acesso = ? WHERE id = ?", (agora, padrinho["id"]))
                    return redirect(url_for("padrinhos_area"))
            registrar_falha_login("padrinho", usuario)
            erro = "Usuário ou senha inválidos."

    return render_template("padrinhos_login.html", erro=erro, usuario=usuario_digitado), (401 if erro else 200)


@app.route("/padrinhos")
@padrinho_required
def padrinhos_area():
    with conexao() as conn:
        padrinho = conn.execute("SELECT * FROM padrinhos WHERE id = ?", (session["padrinho_id"],)).fetchone()
        mensagens = [
            dict(m)
            for m in conn.execute(
                "SELECT autor, mensagem, strftime('%d/%m/%Y %H:%M', criado_em, 'localtime') AS criado_em FROM padrinhos_mensagens ORDER BY id DESC LIMIT 30"
            ).fetchall()
        ]

    try:
        checklist = json.loads(padrinho["checklist_json"] or "{}")
    except json.JSONDecodeError:
        checklist = {}

    return render_template(
        "padrinhos.html",
        padrinho=dict(padrinho),
        checklist=checklist,
        mensagens=mensagens,
        manual_padrinhos=MANUAL_PADRINHOS,
    )


@app.route("/padrinhos/logout")
def padrinhos_logout():
    session.pop("padrinho_id", None)
    return redirect(url_for("padrinhos_login"))


@app.route("/api/padrinhos/checklist", methods=["POST"])
@padrinho_required
def api_padrinho_checklist():
    dados = request.get_json(silent=True) or {}
    checklist_limpo = {k: bool(dados.get(k)) for k in CHECKLIST_CHAVES}
    with conexao() as conn:
        conn.execute(
            "UPDATE padrinhos SET checklist_json = ? WHERE id = ?",
            (json.dumps(checklist_limpo), session["padrinho_id"]),
        )
    return jsonify({"ok": True})


@app.route("/api/padrinhos/mensagem", methods=["POST"])
@padrinho_required
def api_padrinho_mensagem():
    dados = request.get_json(silent=True) or {}
    mensagem = limpar_texto_longo(dados.get("mensagem"), 500)
    if len(mensagem) < 2:
        return erro_json("Escreva uma mensagem antes de enviar.")

    with conexao() as conn:
        padrinho = conn.execute("SELECT nome FROM padrinhos WHERE id = ?", (session["padrinho_id"],)).fetchone()
        autor = padrinho["nome"] if padrinho else "Padrinho"
        conn.execute(
            "INSERT INTO padrinhos_mensagens (padrinho_id, autor, mensagem) VALUES (?, ?, ?)",
            (session["padrinho_id"], autor, mensagem),
        )

    return jsonify({"ok": True, "autor": autor, "mensagem": mensagem})


# =========================================================
# ÁREA ADMINISTRATIVA
# =========================================================
@app.route("/admin/login", methods=["GET", "POST"])
def admin_login():
    if session.get("admin_logado"):
        return redirect(url_for("admin_dashboard"))

    erro = None
    if request.method == "POST":
        usuario = limpar_texto(request.form.get("usuario"), 100).lower()
        senha = request.form.get("senha", "")

        if login_bloqueado("admin"):
            erro = "Muitas tentativas incorretas. Aguarde alguns minutos e tente novamente."
        else:
            usuario_ok = hmac.compare_digest(usuario.encode(), ADMIN_USER.encode())
            senha_ok = check_password_hash(ADMIN_PASSWORD_HASH, senha)
            if usuario_ok and senha_ok:
                limpar_falhas_login("admin")
                session.permanent = True
                session["admin_logado"] = True
                return redirect(url_for("admin_dashboard"))
            registrar_falha_login("admin")
            erro = "Usuário ou senha incorretos."

    return render_template("admin_login.html", erro=erro), (401 if erro else 200)


@app.route("/admin")
@admin_required
def admin_dashboard():
    return render_template("admin.html", resumo=montar_resumo_admin(), avisos=avisos_seguranca(), max_upload_mb=MAX_UPLOAD_MB)


@app.route("/admin/logout")
def admin_logout():
    session.pop("admin_logado", None)
    return redirect(url_for("admin_login"))


@app.route("/api/admin/resumo")
@admin_required
def api_admin_resumo():
    return jsonify(montar_resumo_admin())


@app.route("/api/admin/upload-imagem", methods=["POST"])
@admin_required
def api_admin_upload_imagem():
    arquivo = request.files.get("imagem")
    if not arquivo or not arquivo.filename:
        return erro_json("Nenhum arquivo enviado.")

    cabecalho = arquivo.stream.read(16)
    arquivo.stream.seek(0)
    tipo = detectar_tipo_imagem(cabecalho)
    if tipo == "heic":
        return erro_json("Fotos HEIC (iPhone) não abrem nos navegadores. Converta para JPG ou tire um print da foto e envie novamente.")
    if not tipo:
        return erro_json("O arquivo não é uma imagem válida. Use PNG, JPG, WEBP ou GIF.")

    nome_arquivo = f"{uuid.uuid4().hex}.{tipo}"
    caminho_completo = os.path.join(UPLOAD_FOLDER, nome_arquivo)
    dados_bytes = arquivo.stream.read()
    if not dados_bytes:
        return erro_json("O arquivo enviado está vazio.")
    with open(caminho_completo, "wb") as f_out:
        f_out.write(dados_bytes)

    url_relativa = UPLOAD_URL_PREFIX + nome_arquivo
    with conexao() as conn:
        salvar_upload_no_banco(conn, url_relativa, tipo, dados_bytes)

    return jsonify({"ok": True, "url": url_relativa})


@app.route("/api/admin/confirmacoes/<int:conf_id>", methods=["DELETE"])
@admin_required
def api_admin_del_confirmacao(conf_id):
    with conexao() as conn:
        cur = conn.execute("DELETE FROM confirmacoes WHERE id = ?", (conf_id,))
        if cur.rowcount == 0:
            return erro_json("Confirmação não encontrada.", 404)
    return jsonify({"ok": True, "resumo": montar_resumo_admin()})


@app.route("/api/admin/confirmacoes/<int:conf_id>/acompanhantes/<int:acomp_id>", methods=["DELETE"])
@admin_required
def api_admin_del_acompanhante(conf_id, acomp_id):
    with conexao() as conn:
        cur = conn.execute("DELETE FROM acompanhantes WHERE id = ? AND confirmacao_id = ?", (acomp_id, conf_id))
        if cur.rowcount == 0:
            return erro_json("Acompanhante não encontrado.", 404)
    return jsonify({"ok": True, "resumo": montar_resumo_admin()})


def _dados_presente(d):
    if not isinstance(d, dict):
        raise ErroValidacao("Dados do presente inválidos.")
    nome = limpar_texto(d.get("nome"), 200)
    if len(nome) < 2 or len(nome) > 120:
        raise ErroValidacao("Informe o nome do presente (2 a 120 caracteres).")
    descricao = limpar_texto(d.get("descricao"), 600)
    if len(descricao) > 500:
        raise ErroValidacao("A descrição pode ter no máximo 500 caracteres.")
    return {
        "nome": nome,
        "descricao": descricao,
        "valor": validar_valor(d.get("valor")),
        "imagem_url": normalizar_imagem_url(d.get("imagem_url")),
        "link_externo": normalizar_link_loja(d.get("link_externo")),
    }


@app.route("/api/admin/presentes", methods=["POST"])
@admin_required
def api_admin_criar_presente():
    p = _dados_presente(request.get_json(silent=True))
    with conexao() as conn:
        if conn.execute("SELECT 1 FROM presentes WHERE LOWER(nome) = LOWER(?)", (p["nome"],)).fetchone():
            return erro_json("Já existe um presente com esse nome.")
        conn.execute(
            "INSERT INTO presentes (nome, descricao, valor, imagem_url, link_externo) VALUES (?, ?, ?, ?, ?)",
            (p["nome"], p["descricao"], p["valor"], p["imagem_url"], p["link_externo"]),
        )
    return jsonify({"ok": True, "resumo": montar_resumo_admin()})


@app.route("/api/admin/presentes/<int:presente_id>", methods=["PUT"])
@admin_required
def api_admin_editar_presente(presente_id):
    p = _dados_presente(request.get_json(silent=True))
    with conexao() as conn:
        atual = conn.execute("SELECT * FROM presentes WHERE id = ?", (presente_id,)).fetchone()
        if not atual:
            return erro_json("Presente não encontrado.", 404)
        if conn.execute("SELECT 1 FROM presentes WHERE LOWER(nome) = LOWER(?) AND id <> ?", (p["nome"], presente_id)).fetchone():
            return erro_json("Já existe outro presente com esse nome.")
        conn.execute(
            "UPDATE presentes SET nome = ?, descricao = ?, valor = ?, imagem_url = ?, link_externo = ? WHERE id = ?",
            (p["nome"], p["descricao"], p["valor"], p["imagem_url"], p["link_externo"], presente_id),
        )
        if atual["imagem_url"] != p["imagem_url"]:
            remover_upload_se_orfao(conn, atual["imagem_url"])
    return jsonify({"ok": True, "resumo": montar_resumo_admin()})


@app.route("/api/admin/presentes/<int:presente_id>", methods=["DELETE"])
@admin_required
def api_admin_excluir_presente(presente_id):
    with conexao() as conn:
        atual = conn.execute("SELECT imagem_url FROM presentes WHERE id = ?", (presente_id,)).fetchone()
        if not atual:
            return erro_json("Presente não encontrado.", 404)
        conn.execute("DELETE FROM presentes WHERE id = ?", (presente_id,))
        remover_upload_se_orfao(conn, atual["imagem_url"])
    return jsonify({"ok": True, "resumo": montar_resumo_admin()})


@app.route("/api/admin/presentes/<int:presente_id>/liberar", methods=["POST"])
@admin_required
def api_admin_liberar_presente(presente_id):
    with conexao() as conn:
        cur = conn.execute(
            "UPDATE presentes SET status = 'disponivel', presenteado_por = '', presenteado_em = '' WHERE id = ?",
            (presente_id,),
        )
        if cur.rowcount == 0:
            return erro_json("Presente não encontrado.", 404)
    return jsonify({"ok": True, "resumo": montar_resumo_admin()})


@app.route("/api/admin/presentes/divertidos", methods=["POST"])
@admin_required
def api_admin_presentes_divertidos():
    divertidos = [
        ("Patrocínio para a Noiva não atrasar", "Ajude na logística da pontualidade (missão quase impossível).", 150.00),
        ("Cota de Paciência para o Noivo", "Estoque renovável para os primeiros meses de casados.", 120.00),
        ("Vale Pizza do Primeiro Mês", "Quando ninguém quiser lavar louça à noite.", 95.00),
        ("Primeiro Lugar na Fila do Buffet", "Direito simbólico (mas sujeito a aprovação do cerimonial).", 200.00),
    ]
    adicionados = 0
    with conexao() as conn:
        for nome, desc, val in divertidos:
            if not conn.execute("SELECT 1 FROM presentes WHERE LOWER(nome) = LOWER(?)", (nome,)).fetchone():
                conn.execute(
                    "INSERT INTO presentes (nome, descricao, valor, imagem_url, status) VALUES (?, ?, ?, '', 'disponivel')",
                    (nome, desc, val),
                )
                adicionados += 1
    return jsonify({"ok": True, "adicionados": adicionados, "resumo": montar_resumo_admin()})

@app.route("/api/admin/presentes/casa", methods=["POST"])
@admin_required
def api_admin_presentes_casa():
    itens_casa = [
        # ==================== ELETRODOMÉSTICOS ====================
        ("Máquina de Lavar Brastemp 14kg", "Lavadora automática com Smart Sensor, cesto inox e múltiplos ciclos de lavagem.", 1999.90, "", "https://www.havan.com.br/catalogsearch/result/?q=maquina+de+lavar+14kg"),
        ("Fogão 5 Bocas Mesa de Vidro", "Fogão 5 bocas com acendimento automático, trempes resistentes e forno amplo.", 1699.90, "", "https://www.havan.com.br/catalogsearch/result/?q=fogao+5+bocas+mesa+de+vidro"),
        ("Micro-ondas Electrolux 36 Litros Prata", "Micro-ondas de bancada ME36S com menu prático e função tira odor.", 599.90, "", "https://www.havan.com.br/micro-ondas-electrolux-36-litros-de-bancada-prata-me36s/p"),
        ("Purificador de Água Gelada", "Purificador bivolt com filtragem eficiente para água pura e gelada todos os dias.", 649.90, "", "https://www.havan.com.br/catalogsearch/result/?q=purificador+de+agua+gelada"),
        ("Smart TV 50 Polegadas 4K", "Smart TV 4K para nossas sessões de filmes e séries no sofá.", 2199.90, "", "https://www.havan.com.br/catalogsearch/result/?q=smart+tv+50+4k"),
        ("Ventilador de Coluna Silencioso 40cm", "Ventilador de coluna com ajuste de altura e 3 velocidades para os dias quentes.", 249.90, "", "https://www.havan.com.br/catalogsearch/result/?q=ventilador+de+coluna"),
        # ==================== ELETROPORTÁTEIS DE COZINHA ====================
        ("Liquidificador Turbo com Filtro Inox", "Liquidificador potente com copo resistente e filtro para sucos e vitaminas.", 139.90, "", "https://www.havan.com.br/catalogsearch/result/?q=liquidificador"),
        ("Batedeira Planetária Inox 900W", "Batedeira planetária com 12 velocidades e 3 batedores para massas leves e pesadas.", 499.90, "", "https://www.havan.com.br/catalogsearch/result/?q=batedeira+planetaria"),
        ("Panela de Pressão Elétrica 6 Litros", "Panela de pressão digital com timer programável e travas de segurança.", 499.90, "", "https://www.havan.com.br/catalogsearch/result/?q=panela+de+pressao+eletrica"),
        ("Panela Elétrica de Arroz", "Panela de arroz com bandeja para legumes no vapor e função manter aquecido.", 199.90, "", "https://www.havan.com.br/catalogsearch/result/?q=panela+eletrica+de+arroz"),
        ("Cafeteira Elétrica Programável", "Cafeteira elétrica com jarra resistente para acordar com café fresquinho.", 249.90, "", "https://www.havan.com.br/catalogsearch/result/?q=cafeteira+eletrica"),
        ("Cafeteira Dolce Gusto Genio S Plus", "Cafeteira multibebidas de cápsulas Arno para cafés, cappuccinos e chocolates.", 499.90, "", "https://www.havan.com.br/catalogsearch/result/?q=cafeteira+dolce+gusto"),
        ("Sanduicheira e Grill Inox Oster 1000W", "Sanduicheira grill antiaderente ideal para lanches rápidos e grelhados.", 199.90, "", "https://www.havan.com.br/catalogsearch/result/?q=sanduicheira+grill+inox"),
        ("Mixer 3 em 1 (Mixer, Processador e Fouet)", "Kit versátil para preparar cremes, vitaminas, molhos e temperos rapidamente.", 199.90, "", "https://www.havan.com.br/catalogsearch/result/?q=mixer+3+em+1"),
        ("Multiprocessador de Alimentos 5 em 1", "Multiprocessador potente para fatiar, ralar, triturar e bater receitas.", 399.90, "", "https://www.havan.com.br/catalogsearch/result/?q=multiprocessador+de+alimentos"),
        ("Chaleira Elétrica 1,8 Litros", "Chaleira prática com desligamento automático para ferver água em minutos.", 99.90, "", "https://www.havan.com.br/catalogsearch/result/?q=chaleira+eletrica"),
        ("Torradeira Elétrica Inox", "Torradeira com níveis de tostagem e bandeja coletora de migalhas.", 149.90, "", "https://www.havan.com.br/catalogsearch/result/?q=torradeira+eletrica"),
        ("Espremedor de Frutas Elétrico", "Espremedor prático para suco natural de laranja e limão no café da manhã.", 119.90, "", "https://www.havan.com.br/catalogsearch/result/?q=espremedor+de+frutas"),
        ("Pipoqueira Elétrica", "Pipoqueira prática sem óleo para nossas noites de cinema em casa.", 149.90, "", "https://www.havan.com.br/catalogsearch/result/?q=pipoqueira+eletrica"),
        # ==================== LOUÇAS, TALHERES E MESA POSTA ====================
        ("Jogo de Jantar 20 Peças Havan Casa", "Aparelho de jantar completo em cerâmica com pratos rasos, fundos, sobremesa e xícaras.", 299.90, "", "https://www.havan.com.br/catalogsearch/result/?q=jogo+de+jantar+20+pecas"),
        ("Jogo de Pratos Rasos 6 Peças", "Conjunto de 6 pratos rasos em porcelana/cerâmica para almoços e jantares.", 129.90, "", "https://www.havan.com.br/catalogsearch/result/?q=prato+raso"),
        ("Jogo de Pratos Fundos 6 Peças", "Conjunto de 6 pratos fundos para massas, risotos, caldos e sopas.", 119.90, "", "https://www.havan.com.br/catalogsearch/result/?q=prato+fundo"),
        ("Jogo de Pratos de Sobremesa 6 Peças", "Conjunto de 6 pratos de sobremesa para bolos, tortas e café da tarde.", 99.90, "", "https://www.havan.com.br/catalogsearch/result/?q=prato+de+sobremesa"),
        ("Faqueiro Tramontina Laguna Inox 36 Peças", "Faqueiro completo em aço inox para receber família e amigos à mesa.", 249.99, "", "https://www.havan.com.br/catalogsearch/result/?q=faqueiro+tramontina+laguna"),
        ("Jogo de Talheres Tramontina Ipanema 24 Peças", "Conjunto resistente em aço inox ideal para as refeições do dia a dia.", 89.99, "", "https://www.havan.com.br/catalogsearch/result/?q=faqueiro+tramontina+ipanema+24"),
        ("Jogo de Copos de Vidro 6 Peças", "Conjunto de 6 copos long drink resistentes para água, sucos e refrigerantes.", 59.99, "", "https://www.havan.com.br/catalogsearch/result/?q=jogo+de+copos+vidro+6+pecas"),
        ("Jogo de Taças de Vinho Cristal 6 Peças", "Conjunto de 6 taças em cristal para brindar momentos especiais.", 149.90, "", "https://www.havan.com.br/catalogsearch/result/?q=jogo+de+tacas+vinho+cristal"),
        ("Jogo de Taças de Espumante 6 Peças", "Conjunto de 6 taças flute para comemorações em casa.", 129.90, "", "https://www.havan.com.br/catalogsearch/result/?q=jogo+de+tacas+espumante"),
        ("Jogo de Taças de Sobremesa 6 Peças", "Conjunto de 6 taças de vidro para sorvetes, mousses e doces.", 79.99, "", "https://www.havan.com.br/catalogsearch/result/?q=jogo+tacas+sobremesa"),
        ("Jogo de Xícaras de Café com Pires 6 Peças", "Conjunto de xícaras em porcelana para servir o cafezinho das visitas.", 99.99, "", "https://www.havan.com.br/catalogsearch/result/?q=jogo+xicaras+cafe"),
        ("Jogo de Xícaras de Chá com Pires 6 Peças", "Conjunto de xícaras grandes para café da manhã e chá da tarde.", 129.90, "", "https://www.havan.com.br/catalogsearch/result/?q=jogo+xicaras+cha"),
        ("Jarra de Vidro 1,5 Litros", "Jarra de vidro resistente para servir sucos e água aromatizada à mesa.", 59.99, "", "https://www.havan.com.br/catalogsearch/result/?q=jarra+de+vidro"),
        ("Garrafa Térmica Inox 1 Litro", "Garrafa térmica que mantém café ou chá quentinho por horas.", 99.99, "", "https://www.havan.com.br/catalogsearch/result/?q=garrafa+termica+1+litro"),
        ("Conjunto de Travessas de Porcelana", "Travessas brancas versáteis para servir pratos quentes, carnes e saladas.", 139.90, "", "https://www.havan.com.br/catalogsearch/result/?q=travessa+porcelana"),
        ("Kit 6 Sousplats e Jogos Americanos", "Conjunto para deixar a mesa posta elegante em almoços e jantares.", 119.90, "", "https://www.havan.com.br/catalogsearch/result/?q=sousplat"),
        ("Toalha de Mesa Retangular 6 Lugares Havan Casa", "Toalha de mesa prática e bonita para o dia a dia e ocasiões especiais.", 89.99, "", "https://www.havan.com.br/catalogsearch/result/?q=toalha+de+mesa+6+lugares"),
        ("Boleira de Vidro com Tampa", "Prato para bolo com cúpula transparente para conservar bolos sempre frescos.", 99.99, "", "https://www.havan.com.br/catalogsearch/result/?q=boleira+vidro+tampa"),
        # ==================== PANELAS, FORMAS E UTENSÍLIOS ====================
        ("Jogo de Panelas Tramontina Califórnia 7 Peças", "Conjunto antiaderente completo com tampas de vidro temperado.", 399.90, "", "https://www.havan.com.br/catalogsearch/result/?q=jogo+de+panelas+tramontina+7+pecas"),
        ("Panela de Pressão Antiaderente 4,5 Litros", "Panela de pressão tradicional resistente e segura para o dia a dia.", 199.90, "", "https://www.havan.com.br/catalogsearch/result/?q=panela+de+pressao+4+5+litros"),
        ("Frigideira Antiaderente Grande com Tampa", "Frigideira funda ideal para grelhados, panquecas, ovos e refogados.", 119.90, "", "https://www.havan.com.br/catalogsearch/result/?q=frigideira+antiaderente+com+tampa"),
        ("Conjunto de Assadeiras Antiaderentes 3 Peças", "Assadeiras retangulares em tamanhos P, M e G para assados e bolos.", 119.90, "", "https://www.havan.com.br/catalogsearch/result/?q=conjunto+assadeiras+antiaderente"),
        ("Conjunto de Refratários Marinex com Tampa", "Travessas de vidro que vão do forno direto para a mesa e geladeira.", 129.90, "", "https://www.havan.com.br/catalogsearch/result/?q=conjunto+marinex+com+tampa"),
        ("Jogo de Facas em Inox com Cepo 6 Peças", "Facas de chef, carne, pão e legumes com suporte organizador de bancada.", 149.90, "", "https://www.havan.com.br/catalogsearch/result/?q=jogo+de+facas+com+cepo"),
        ("Kit Utensílios de Cozinha em Silicone", "Conjunto com espátula, concha, escumadeira, pegador e colher que não riscam panelas.", 99.99, "", "https://www.havan.com.br/catalogsearch/result/?q=kit+utensilios+silicone"),
        ("Conjunto de Potes Herméticos Organizadores", "Kit de potes com vedação hermética para geladeira, freezer e despensa.", 129.90, "", "https://www.havan.com.br/catalogsearch/result/?q=conjunto+potes+hermeticos"),
        ("Escorredor de Louças em Aço Inox", "Escorredor funcional e durável com porta-talheres para a pia da cozinha.", 119.90, "", "https://www.havan.com.br/catalogsearch/result/?q=escorredor+de+loucas+inox"),
        ("Kit Tábua de Corte e Porta-Condimentos", "Tábua resistente para preparo de alimentos e porta-temperos organizador.", 89.99, "", "https://www.havan.com.br/catalogsearch/result/?q=porta+condimentos"),
        # ==================== LAVANDERIA E LIMPEZA ====================
        ("Aspirador Vertical Electrolux 2 em 1 STK17", "Aspirador potente de 1600W com filtro HEPA para manter a casa sempre limpa.", 299.90, "", "https://www.havan.com.br/catalogsearch/result/?q=aspirador+vertical+2+em+1"),
        ("Aspirador de Pó Robô WAP", "Robô aspirador automático para ajudar na limpeza diária sem esforço.", 699.90, "", "https://www.havan.com.br/catalogsearch/result/?q=aspirador+robo+wap"),
        ("Ferro de Passar a Vapor Electrolux ESI51", "Ferro a vapor e seco PowerVapour que desliza fácil e desamassa rápido.", 199.90, "", "https://www.havan.com.br/catalogsearch/result/?q=ferro+de+passar+a+vapor"),
        ("Passadeira a Vapor Portátil Oster", "Vaporizador portátil prático para desamassar roupas direto no cabide.", 199.90, "", "https://www.havan.com.br/catalogsearch/result/?q=passadeira+a+vapor+portatil"),
        ("Tábua de Passar Roupas Dobrável", "Mesa de passar resistente com regulagem de altura e suporte para ferro.", 179.90, "", "https://www.havan.com.br/catalogsearch/result/?q=tabua+de+passar+roupas"),
        ("Mop Giratório com Balde Inox", "Mop com centrífuga em inox e refil de microfibra para limpeza rápida do piso.", 129.90, "", "https://www.havan.com.br/catalogsearch/result/?q=mop+giratorio"),
        ("Varal de Chão Dobrável com Abas", "Varal resistente e compacto para secar roupas com praticidade.", 119.90, "", "https://www.havan.com.br/catalogsearch/result/?q=varal+de+chao+com+abas"),
        ("Lixeira Inox com Pedal 12 Litros", "Lixeira com balde interno removível e fechamento prático para cozinha.", 119.90, "", "https://www.havan.com.br/catalogsearch/result/?q=lixeira+inox+pedal"),
        ("Cesto Organizador de Roupas com Tampa", "Cesto espaçoso e ventilado para manter a lavanderia sempre organizada.", 89.99, "", "https://www.havan.com.br/catalogsearch/result/?q=cesto+de+roupa"),
        # ==================== CAMA, BANHO E CASA ====================
        ("Jogo de Cama Queen 200 Fios Buona Fortuna", "Jogo de lençol 100% algodão 200 fios macio e respirável (3 peças).", 119.99, "", "https://www.havan.com.br/catalogsearch/result/?q=jogo+de+cama+queen+200+fios"),
        ("Jogo de Cama Queen Malha Paris Havan Casa", "Jogo de cama 100% algodão em malha confortável para o dia a dia.", 69.99, "", "https://www.havan.com.br/catalogsearch/result/?q=jogo+de+cama+queen+malha+paris"),
        ("Kit Cobre-Leito Queen 3 Peças Havan Casa", "Cobre-leito dupla face com porta-travesseiros para deixar o quarto aconchegante.", 179.90, "", "https://www.havan.com.br/catalogsearch/result/?q=cobre+leito+queen"),
        ("Edredom Queen Dupla Face Havan Casa", "Edredom macio e quentinho para as noites mais frias.", 199.90, "", "https://www.havan.com.br/catalogsearch/result/?q=edredom+queen"),
        ("Kit 2 Travesseiros Viscoelástico Nasa", "Par de travesseiros anatômicos para garantir ótimas noites de sono.", 139.90, "", "https://www.havan.com.br/catalogsearch/result/?q=travesseiro+nasa"),
        ("Protetor de Colchão Queen Impermeável", "Capa protetora impermeável e silenciosa para aumentar a vida útil do colchão.", 89.99, "", "https://www.havan.com.br/catalogsearch/result/?q=protetor+de+colchao+queen+impermeavel"),
        ("Kit 2 Toalhas Super Banho Buddemeyer Havan Casa", "Toalhas 100% algodão Ultra Soft com alta absorção e toque macio.", 199.98, "", "https://www.havan.com.br/catalogsearch/result/?q=toalha+super+banho+buddemeyer"),
        ("Kit 2 Toalhas Super Banho Karsten Lumina", "Toalhas 100% algodão encorpadas e super absorventes para o casal.", 179.98, "", "https://www.havan.com.br/catalogsearch/result/?q=toalha+super+banho+karsten"),
        ("Kit 2 Toalhas de Rosto + 2 Toalhas de Piso", "Conjunto 100% algodão Havan Casa para completar o banheiro.", 99.96, "", "https://www.havan.com.br/catalogsearch/result/?q=toalha+de+rosto+havan+casa"),
        ("Kit Acessórios de Banheiro 4 Peças", "Porta-sabonete líquido, porta-escovas, saboneteira e bandeja organizadora.", 99.99, "", "https://www.havan.com.br/catalogsearch/result/?q=kit+banheiro+4+pecas"),
        ("Cortina Blackout Sala/Quarto Havan Casa", "Cortina com bloqueio de luminosidade para mais conforto e privacidade.", 169.90, "", "https://www.havan.com.br/catalogsearch/result/?q=cortina+blackout"),
        ("Tapete para Sala 2,00x2,50m Havan Casa", "Tapete macio em tom neutro para deixar a sala mais acolhedora.", 299.90, "", "https://www.havan.com.br/catalogsearch/result/?q=tapete+para+sala+2+00x2+50"),
    ]

    adicionados = 0
    with conexao() as conn:
        for nome, desc, val, img_url, loja_url in itens_casa:
            if not conn.execute("SELECT 1 FROM presentes WHERE LOWER(nome) = LOWER(?)", (nome,)).fetchone():
                conn.execute(
                    "INSERT INTO presentes (nome, descricao, valor, imagem_url, link_externo, status) VALUES (?, ?, ?, ?, ?, 'disponivel')",
                    (nome, desc, val, img_url, loja_url),
                )
                adicionados += 1

    return jsonify({"ok": True, "adicionados": adicionados, "resumo": montar_resumo_admin()})

def _dados_padrinho(d, exigir_senha):
    if not isinstance(d, dict):
        raise ErroValidacao("Dados do padrinho inválidos.")
    nome = limpar_texto(d.get("nome"), 200)
    if len(nome) < 2 or len(nome) > 120:
        raise ErroValidacao("Informe o nome do padrinho/madrinha (2 a 120 caracteres).")
    papel = d.get("papel") or "Padrinho"
    if papel == "Casal":
        papel = "Casal de Padrinhos"
    if papel not in PAPEIS_PADRINHO:
        raise ErroValidacao("Papel inválido. Escolha Padrinho, Madrinha ou Casal de Padrinhos.")
    usuario = validar_usuario(d.get("usuario"))
    senha_bruta = d.get("senha") or ""
    senha = None
    if exigir_senha or senha_bruta:
        senha = validar_senha(senha_bruta, usuario)
    par_nome = limpar_texto(d.get("par_nome"), 200)
    if len(par_nome) > 120:
        raise ErroValidacao("O campo 'Par na entrada' pode ter no máximo 120 caracteres.")
    observacao = limpar_texto_longo(d.get("observacao"), 500)
    return {"nome": nome, "papel": papel, "usuario": usuario, "senha": senha, "par_nome": par_nome, "observacao": observacao}


def _usuario_em_uso(conn, usuario, ignorar_id=None):
    sql = "SELECT 1 FROM padrinhos WHERE LOWER(usuario) = ?"
    params = [usuario]
    if ignorar_id is not None:
        sql += " AND id <> ?"
        params.append(ignorar_id)
    return bool(conn.execute(sql, params).fetchone())


def montar_link_whatsapp_padrinho(nome, papel, usuario, senha, telefone, cfg, atualizacao=False):
    """Gera a mensagem e o link oficial https://wa.me/55DDDNUMERO?text=... para enviar o convite ou atualização de login/senha ao padrinho."""
    digitos = re.sub(r"\D", "", str(telefone or ""))
    if digitos.startswith("55") and len(digitos) in (12, 13):
        digitos = digitos[2:]
    wa_dest = f"55{digitos}" if len(digitos) in (10, 11) else ""

    if atualizacao:
        linhas = [
            f"Olá, {nome}! Aqui são os noivos ({cfg['noivos']})!",
            "Seus dados de acesso para a *Área dos Padrinhos* no site do nosso casamento foram atualizados:",
            "",
            f"- *Novo Usuário:* {usuario}",
        ]
        if senha:
            linhas.append(f"- *Nova Senha:* {senha}")
        else:
            linhas.append("- *Senha:* (mantida a sua senha atual)")
        linhas.extend(
            [
                "",
                "Acesse em: https://save-the-date-2027.com.br/padrinhos",
                "Qualquer dúvida estamos por aqui!",
            ]
        )
    else:
        linhas = [
            f"Olá, {nome}! Aqui são os noivos ({cfg['noivos']})!",
            f"Temos a alegria de confirmar você como *{papel}* do nosso casamento em {cfg['data_exibicao']}!",
            "",
            "Criamos seu acesso exclusivo para a *Área dos Padrinhos* no nosso site (com paleta de cores, trajes, cronograma e mural):",
            f"- *Usuário:* {usuario}",
            f"- *Senha:* {senha}",
            "",
            "Acesse em: https://save-the-date-2027.com.br/padrinhos",
            "Muito obrigado por fazer parte desse momento tão especial conosco!",
        ]
    mensagem = "\n".join(linhas)
    url = f"https://wa.me/{wa_dest}?text={quote(mensagem)}" if wa_dest else ""
    return mensagem, url


def _buscar_telefone_convidado_por_nome(conn, nome):
    """Tenta localizar o telefone de um convidado titular ou acompanhante pelo nome caso o padrinho ainda não tenha telefone salvo."""
    if not nome:
        return ""
    row = conn.execute("SELECT telefone FROM confirmacoes WHERE LOWER(nome) = LOWER(?) LIMIT 1", (nome,)).fetchone()
    if row and row["telefone"] and row["telefone"] != "Cadastro Manual":
        return row["telefone"]
    row_ac = conn.execute(
        "SELECT c.telefone FROM acompanhantes a JOIN confirmacoes c ON c.id = a.confirmacao_id WHERE LOWER(a.nome) = LOWER(?) LIMIT 1",
        (nome,),
    ).fetchone()
    if row_ac and row_ac["telefone"] and row_ac["telefone"] != "Cadastro Manual":
        return row_ac["telefone"]
    return ""


@app.route("/api/admin/padrinhos", methods=["POST"])
@admin_required
def api_admin_criar_padrinho():
    d = request.get_json(silent=True) or {}
    p = _dados_padrinho(d, exigir_senha=True)
    telefone = limpar_texto(d.get("telefone") or "", 40)
    with conexao() as conn:
        cfg = carregar_config_casamento(conn)
        if not telefone:
            telefone = _buscar_telefone_convidado_por_nome(conn, p["nome"])
        if _usuario_em_uso(conn, p["usuario"]):
            return erro_json(f"O usuário \"{p['usuario']}\" já está em uso por outro padrinho.")
        conn.execute(
            "INSERT INTO padrinhos (nome, papel, par_nome, telefone, usuario, senha_hash, observacao) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (p["nome"], p["papel"], p["par_nome"], telefone, p["usuario"], generate_password_hash(p["senha"]), p["observacao"]),
        )
    msg_wa, url_wa = montar_link_whatsapp_padrinho(p["nome"], p["papel"], p["usuario"], p["senha"], telefone, cfg, atualizacao=False)
    return jsonify(
        {
            "ok": True,
            "usuario": p["usuario"],
            "senha_criada": p["senha"],
            "whatsapp_padrinho_msg": msg_wa,
            "whatsapp_padrinho_url": url_wa,
            "resumo": montar_resumo_admin(),
        }
    )


@app.route("/api/admin/padrinhos/promover", methods=["POST"])
@admin_required
def api_admin_promover_padrinho():
    """Promove um convidado da lista (titular ou acompanhante) a Padrinho/Madrinha, gerando login e senha + link do WhatsApp."""
    import unicodedata

    d = request.get_json(silent=True) or {}
    nome = limpar_texto(d.get("nome"), 120)
    if len(nome) < 2:
        return erro_json("Informe o nome do convidado para promover a padrinho.")

    papel = d.get("papel") or "Padrinho"
    if papel == "Casal":
        papel = "Casal de Padrinhos"
    if papel not in PAPEIS_PADRINHO:
        papel = "Padrinho"

    par_nome = limpar_texto(d.get("par_nome"), 120)
    observacao = limpar_texto_longo(d.get("observacao"), 500)
    telefone = limpar_texto(d.get("telefone") or "", 40)

    usuario_bruto = (d.get("usuario") or "").strip().lower()
    if not usuario_bruto:
        sem_acento = "".join(c for c in unicodedata.normalize("NFD", nome) if unicodedata.category(c) != "Mn")
        usuario_bruto = re.sub(r"[^a-z0-9]+", ".", sem_acento.lower()).strip(".")[:26]
        if len(usuario_bruto) < 3:
            usuario_bruto = f"padrinho.{secrets.randbelow(900) + 100}"

    senha_bruta = (d.get("senha") or "").strip()
    if not senha_bruta:
        alfabeto = "abcdefghjkmnpqrstuvwxyz23456789"
        senha_bruta = "".join(secrets.choice(alfabeto) for _ in range(8))

    with conexao() as conn:
        cfg = carregar_config_casamento(conn)
        if not telefone:
            telefone = _buscar_telefone_convidado_por_nome(conn, nome)
        usuario_final = usuario_bruto
        suf = 1
        while _usuario_em_uso(conn, usuario_final):
            suf += 1
            usuario_final = f"{usuario_bruto[:24]}.{suf}"

        usuario_final = validar_usuario(usuario_final)
        senha_final = validar_senha(senha_bruta, usuario_final)

        conn.execute(
            "INSERT INTO padrinhos (nome, papel, par_nome, telefone, usuario, senha_hash, observacao) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (nome, papel, par_nome, telefone, usuario_final, generate_password_hash(senha_final), observacao),
        )

    msg_wa, url_wa = montar_link_whatsapp_padrinho(nome, papel, usuario_final, senha_final, telefone, cfg, atualizacao=False)
    return jsonify(
        {
            "ok": True,
            "nome": nome,
            "papel": papel,
            "usuario": usuario_final,
            "senha_criada": senha_final,
            "whatsapp_padrinho_msg": msg_wa,
            "whatsapp_padrinho_url": url_wa,
            "resumo": montar_resumo_admin(),
        }
    )


@app.route("/api/admin/padrinhos/<int:padrinho_id>", methods=["PUT"])
@admin_required
def api_admin_editar_padrinho(padrinho_id):
    d = request.get_json(silent=True) or {}
    p = _dados_padrinho(d, exigir_senha=False)
    telefone = limpar_texto(d.get("telefone") or "", 40)
    with conexao() as conn:
        cfg = carregar_config_casamento(conn)
        atual = conn.execute("SELECT * FROM padrinhos WHERE id = ?", (padrinho_id,)).fetchone()
        if not atual:
            return erro_json("Padrinho não encontrado.", 404)
        if _usuario_em_uso(conn, p["usuario"], ignorar_id=padrinho_id):
            return erro_json(f"O usuário \"{p['usuario']}\" já pertence a outro padrinho.")

        tel_atual = (atual["telefone"] if "telefone" in atual.keys() else "") or ""
        tel_final = telefone or tel_atual or _buscar_telefone_convidado_por_nome(conn, p["nome"])
        credenciais_alteradas = (p["usuario"] != (atual["usuario"] or "").lower()) or bool(p["senha"])

        if p["senha"]:
            conn.execute(
                "UPDATE padrinhos SET nome = ?, papel = ?, par_nome = ?, telefone = ?, usuario = ?, senha_hash = ?, observacao = ? WHERE id = ?",
                (p["nome"], p["papel"], p["par_nome"], tel_final, p["usuario"], generate_password_hash(p["senha"]), p["observacao"], padrinho_id),
            )
        else:
            conn.execute(
                "UPDATE padrinhos SET nome = ?, papel = ?, par_nome = ?, telefone = ?, usuario = ?, observacao = ? WHERE id = ?",
                (p["nome"], p["papel"], p["par_nome"], tel_final, p["usuario"], p["observacao"], padrinho_id),
            )

    msg_wa, url_wa = montar_link_whatsapp_padrinho(
        p["nome"], p["papel"], p["usuario"], p["senha"] or "", tel_final, cfg, atualizacao=True
    )
    return jsonify(
        {
            "ok": True,
            "credenciais_alteradas": credenciais_alteradas,
            "usuario": p["usuario"],
            "senha_criada": p["senha"] or "",
            "whatsapp_padrinho_msg": msg_wa,
            "whatsapp_padrinho_url": url_wa,
            "resumo": montar_resumo_admin(),
        }
    )


@app.route("/api/admin/padrinhos/<int:padrinho_id>", methods=["DELETE"])
@admin_required
def api_admin_excluir_padrinho(padrinho_id):
    with conexao() as conn:
        cur = conn.execute("DELETE FROM padrinhos WHERE id = ?", (padrinho_id,))
        if cur.rowcount == 0:
            return erro_json("Padrinho não encontrado.", 404)
    return jsonify({"ok": True, "resumo": montar_resumo_admin()})


# =========================================================
# ROTAS ADM: CONFIGURAÇÕES (WHATSAPP, LOCALIZAÇÃO, HISTÓRIA),
# CONFIRMAÇÕES (VALIDAÇÃO + CADASTRO MANUAL), FOTOS E RECADOS
# =========================================================
@app.route("/api/admin/configuracoes", methods=["PUT", "POST"])
@admin_required
def api_admin_salvar_configuracoes():
    d = request.get_json(silent=True)
    if not isinstance(d, dict):
        return erro_json("Dados de configuração inválidos.")

    atualizacoes = {}

    if "whatsapp_noivos" in d:
        wa_digits, _ = normalizar_whatsapp_destino(d.get("whatsapp_noivos"))
        atualizacoes["whatsapp_noivos"] = wa_digits

    if "chave_pix" in d:
        pix = limpar_texto(d.get("chave_pix"), 140)
        if not pix:
            raise ErroValidacao("Informe a chave Pix.")
        atualizacoes["chave_pix"] = pix

    if "local" in d:
        local = limpar_texto(d.get("local"), 140)
        if len(local) < 2:
            raise ErroValidacao("Informe o nome do local do evento.")
        atualizacoes["local"] = local

    if "endereco" in d:
        endereco = limpar_texto(d.get("endereco"), 250)
        if len(endereco) < 5:
            raise ErroValidacao("Informe o endereço completo do evento.")
        atualizacoes["endereco"] = endereco

    if "referencia" in d:
        atualizacoes["referencia"] = limpar_texto(d.get("referencia"), 250)

    if "maps_url" in d:
        maps_url = (d.get("maps_url") or "").strip()
        if maps_url and not re.match(r"^https?://", maps_url, re.I):
            maps_url = "https://" + maps_url
        atualizacoes["maps_url"] = maps_url

    if "waze_url" in d:
        waze_url = (d.get("waze_url") or "").strip()
        if waze_url and not re.match(r"^https?://", waze_url, re.I):
            waze_url = "https://" + waze_url
        atualizacoes["waze_url"] = waze_url

    if "maps_embed_url" in d:
        bruto_embed = (d.get("maps_embed_url") or "").strip()
        if bruto_embed:
            m = re.search(r'src=["\']([^"\']+)["\']', bruto_embed, re.I)
            if m:
                bruto_embed = m.group(1).strip()
            if not re.match(r"^https://", bruto_embed, re.I):
                raise ErroValidacao("O link de incorporação do Google Maps deve começar com https:// (ou cole o código <iframe ...> completo).")
        atualizacoes["maps_embed_url"] = bruto_embed

    if "fotos_casamento_liberadas" in d:
        atualizacoes["fotos_casamento_liberadas"] = bool(d.get("fotos_casamento_liberadas"))

    if "historia_titulo" in d:
        titulo = limpar_texto(d.get("historia_titulo"), 120)
        atualizacoes["historia_titulo"] = titulo or "Nossa História"

    if "historia_subtitulo" in d:
        atualizacoes["historia_subtitulo"] = limpar_texto(d.get("historia_subtitulo"), 200)

    if "historia_texto" in d:
        atualizacoes["historia_texto"] = limpar_texto_longo(d.get("historia_texto"), 3000)

    with conexao() as conn:
        salvar_config_casamento(conn, atualizacoes)
        carregar_config_casamento(conn)

    return jsonify({"ok": True, "resumo": montar_resumo_admin()})


@app.route("/api/admin/confirmacoes", methods=["POST"])
@admin_required
def api_admin_criar_confirmacao():
    """Permite aos noivos adicionar convidados manualmente pelo painel administrativo."""
    d = request.get_json(silent=True)
    if not isinstance(d, dict):
        return erro_json("Dados do convidado inválidos.")

    nome = validar_nome(d.get("nome"), "Nome do titular", exigir_sobrenome=False, min_len=2)
    tel_bruto = (d.get("telefone") or "").strip()
    if tel_bruto:
        digitos, telefone = normalizar_telefone(tel_bruto)
    else:
        digitos = ""
        telefone = "Cadastro Manual"
    email = validar_email(d.get("email"))
    observacoes = limpar_texto_longo(d.get("observacoes"), 500)
    acompanhantes = validar_acompanhantes(d.get("acompanhantes") or [], nome)
    validado = 1 if d.get("validado", True) else 0
    status_aprov = "aprovado" if validado else "pendente"

    with conexao() as conn:
        cur = conn.execute(
            "INSERT INTO confirmacoes (nome, telefone, telefone_digitos, email, observacoes, leitura_confirmada, validado, status_aprovacao) VALUES (?, ?, ?, ?, ?, 1, ?, ?)",
            (nome, telefone, digitos, email, observacoes, validado, status_aprov),
        )
        conf_id = cur.lastrowid
        conn.executemany(
            "INSERT INTO acompanhantes (confirmacao_id, nome, parentesco, faixa_etaria, idade) VALUES (?, ?, ?, ?, ?)",
            [(conf_id, a["nome"], a["parentesco"], a["faixa_etaria"], a["idade"]) for a in acompanhantes],
        )

    return jsonify({"ok": True, "resumo": montar_resumo_admin()})


@app.route("/api/admin/confirmacoes/<int:conf_id>/validar", methods=["POST"])
@admin_required
def api_admin_validar_confirmacao(conf_id):
    """
    Aprova (ou recusa/reabre) a solicitação de confirmação de presença e devolve o link
    oficial do WhatsApp do convidado com a mensagem contendo apenas os nomes aprovados.
    """
    d = request.get_json(silent=True) or {}
    acao = (d.get("acao") or "").strip().lower()
    with conexao() as conn:
        cfg = carregar_config_casamento(conn)
        row = conn.execute("SELECT * FROM confirmacoes WHERE id = ?", (conf_id,)).fetchone()
        if not row:
            return erro_json("Confirmação não encontrada.", 404)

        if acao == "recusar":
            novo_validado = 0
            novo_status = "recusado"
        elif acao == "pendente":
            novo_validado = 0
            novo_status = "pendente"
        elif acao == "aprovar" or d.get("validado") is True:
            novo_validado = 1
            novo_status = "aprovado"
        elif d.get("validado") is False:
            novo_validado = 0
            novo_status = "pendente"
        else:
            novo_validado = 0 if row["validado"] else 1
            novo_status = "aprovado" if novo_validado else "pendente"

        conn.execute(
            "UPDATE confirmacoes SET validado = ?, status_aprovacao = ? WHERE id = ?",
            (novo_validado, novo_status, conf_id),
        )
        acomps = [
            dict(a)
            for a in conn.execute("SELECT * FROM acompanhantes WHERE confirmacao_id = ? ORDER BY id ASC", (conf_id,)).fetchall()
        ]
        msg_wa, url_wa = montar_link_whatsapp_convidado(row, acomps, cfg, novo_status)

    return jsonify(
        {
            "ok": True,
            "validado": bool(novo_validado),
            "status_aprovacao": novo_status,
            "whatsapp_retorno_msg": msg_wa,
            "whatsapp_retorno_url": url_wa,
            "resumo": montar_resumo_admin(),
        }
    )


@app.route("/api/admin/confirmacoes/<int:conf_id>/fechar-card", methods=["POST"])
@admin_required
def api_admin_fechar_card_confirmacao(conf_id):
    """Permite fechar/ocultar (ou reexibir) um card de solicitação da fila superior sem apagar o convidado da lista."""
    d = request.get_json(silent=True) or {}
    fechado = 1 if d.get("fechado", True) else 0
    with conexao() as conn:
        cur = conn.execute("UPDATE confirmacoes SET card_fechado = ? WHERE id = ?", (fechado, conf_id))
        if cur.rowcount == 0:
            return erro_json("Confirmação não encontrada.", 404)
    return jsonify({"ok": True, "resumo": montar_resumo_admin()})


@app.route("/api/admin/confirmacoes/<int:conf_id>", methods=["PUT"])
@admin_required
def api_admin_editar_confirmacao(conf_id):
    """Edita os dados de um titular confirmado (nome, telefone, e-mail, observações)."""
    d = request.get_json(silent=True)
    if not isinstance(d, dict):
        return erro_json("Dados inválidos.")

    nome = validar_nome(d.get("nome"), "Nome do titular", exigir_sobrenome=False, min_len=2)
    tel_bruto = (d.get("telefone") or "").strip()
    if tel_bruto and tel_bruto.lower() != "cadastro manual":
        digitos, telefone = normalizar_telefone(tel_bruto)
    else:
        digitos = ""
        telefone = "Cadastro Manual"
    email = validar_email(d.get("email"))
    observacoes = limpar_texto_longo(d.get("observacoes"), 500)
    agora = datetime.now().strftime("%d/%m/%Y %H:%M")

    with conexao() as conn:
        cur = conn.execute(
            "UPDATE confirmacoes SET nome = ?, telefone = ?, telefone_digitos = ?, email = ?, observacoes = ?, atualizado_em = ? WHERE id = ?",
            (nome, telefone, digitos, email, observacoes, agora, conf_id),
        )
        if cur.rowcount == 0:
            return erro_json("Confirmação não encontrada.", 404)

    return jsonify({"ok": True, "resumo": montar_resumo_admin()})


@app.route("/api/admin/confirmacoes/<int:conf_id>/acompanhantes/<int:acomp_id>", methods=["PUT"])
@admin_required
def api_admin_editar_acompanhante(conf_id, acomp_id):
    """Edita os dados de um acompanhante (nome, parentesco, faixa etária e idade)."""
    d = request.get_json(silent=True)
    if not isinstance(d, dict):
        return erro_json("Dados do acompanhante inválidos.")

    nome = validar_nome(d.get("nome"), "Nome do acompanhante", exigir_sobrenome=False, min_len=2)
    parentesco = validar_parentesco(d.get("parentesco"), d.get("parentesco_outro"), prefixo_erro="Acompanhante")
    faixa = d.get("faixa_etaria") or "Adulto"
    if faixa not in FAIXAS_ETARIAS:
        return erro_json("Faixa etária inválida.")
    idade = None
    if faixa == "Criança":
        try:
            idade = int(d.get("idade"))
        except (TypeError, ValueError):
            return erro_json("Informe a idade da criança (0 a 17 anos).")
        if not 0 <= idade <= 17:
            return erro_json("A idade da criança deve estar entre 0 e 17 anos.")

    with conexao() as conn:
        cur = conn.execute(
            "UPDATE acompanhantes SET nome = ?, parentesco = ?, faixa_etaria = ?, idade = ? WHERE id = ? AND confirmacao_id = ?",
            (nome, parentesco, faixa, idade, acomp_id, conf_id),
        )
        if cur.rowcount == 0:
            return erro_json("Acompanhante não encontrado.", 404)

    return jsonify({"ok": True, "resumo": montar_resumo_admin()})


@app.route("/api/admin/fotos/upload", methods=["POST"])
@admin_required
def api_admin_upload_foto():
    arquivo = request.files.get("imagem")
    if not arquivo or not arquivo.filename:
        return erro_json("Nenhum arquivo enviado.")

    cabecalho = arquivo.stream.read(16)
    arquivo.stream.seek(0)
    tipo = detectar_tipo_imagem(cabecalho)
    if tipo == "heic":
        return erro_json("Fotos HEIC (iPhone) não abrem nos navegadores. Converta para JPG ou tire um print da foto.")
    if not tipo:
        return erro_json("O arquivo não é uma imagem válida. Use PNG, JPG, WEBP ou GIF.")

    nome_arquivo = f"{uuid.uuid4().hex}.{tipo}"
    caminho_completo = os.path.join(FOTOS_UPLOAD_FOLDER, nome_arquivo)
    dados_bytes = arquivo.stream.read()
    if not dados_bytes:
        return erro_json("O arquivo enviado está vazio.")
    with open(caminho_completo, "wb") as f_out:
        f_out.write(dados_bytes)

    url_relativa = FOTOS_URL_PREFIX + nome_arquivo
    with conexao() as conn:
        salvar_upload_no_banco(conn, url_relativa, tipo, dados_bytes)

    return jsonify({"ok": True, "url": url_relativa})


@app.route("/api/admin/fotos", methods=["POST"])
@admin_required
def api_admin_criar_foto():
    d = request.get_json(silent=True)
    if not isinstance(d, dict):
        return erro_json("Dados da foto inválidos.")
    categoria = (d.get("categoria") or "casal").strip().lower()
    if categoria not in ("casal", "casamento"):
        return erro_json("Categoria inválida. Use 'casal' ou 'casamento'.")
    imagem_url = normalizar_imagem_url(d.get("imagem_url"))
    if not imagem_url:
        return erro_json("Envie uma foto ou informe o endereço direto da imagem.")
    legenda = limpar_texto(d.get("legenda"), 200)
    autor = limpar_texto(d.get("autor") or "Noivos", 100) or "Noivos"

    with conexao() as conn:
        conn.execute(
            "INSERT INTO fotos (categoria, imagem_url, legenda, autor) VALUES (?, ?, ?, ?)",
            (categoria, imagem_url, legenda, autor),
        )
    return jsonify({"ok": True, "resumo": montar_resumo_admin()})


@app.route("/api/admin/fotos/<int:foto_id>", methods=["DELETE"])
@admin_required
def api_admin_excluir_foto(foto_id):
    with conexao() as conn:
        row = conn.execute("SELECT imagem_url FROM fotos WHERE id = ?", (foto_id,)).fetchone()
        if not row:
            return erro_json("Foto não encontrada.", 404)
        conn.execute("DELETE FROM fotos WHERE id = ?", (foto_id,))
        remover_upload_se_orfao(conn, row["imagem_url"])
    return jsonify({"ok": True, "resumo": montar_resumo_admin()})


@app.route("/api/admin/recados/<int:recado_id>/status", methods=["POST"])
@admin_required
def api_admin_status_recado(recado_id):
    """Permite apenas arquivar ou voltar (restaurar) um recado — sem editar o conteúdo."""
    d = request.get_json(silent=True) or {}
    novo_status = (d.get("status") or "").strip().lower()
    if novo_status not in ("ativo", "arquivado"):
        return erro_json("Status inválido. Use 'ativo' ou 'arquivado'.")
    with conexao() as conn:
        cur = conn.execute("UPDATE recados SET status = ? WHERE id = ?", (novo_status, recado_id))
        if cur.rowcount == 0:
            return erro_json("Recado não encontrado.", 404)
    return jsonify({"ok": True, "resumo": montar_resumo_admin()})


@app.route("/api/admin/recados/<int:recado_id>", methods=["DELETE"])
@admin_required
def api_admin_excluir_recado(recado_id):
    with conexao() as conn:
        cur = conn.execute("DELETE FROM recados WHERE id = ?", (recado_id,))
        if cur.rowcount == 0:
            return erro_json("Recado não encontrado.", 404)
    return jsonify({"ok": True, "resumo": montar_resumo_admin()})


# =========================================================
# COMANDO: IMPORTAR O LEGADO dados.json PARA O SQLITE
# =========================================================
@app.cli.command("importar-json")
def importar_json_cmd():
    """Importa confirmações e presentes do antigo dados.json (sem duplicar)."""
    caminhos = [os.path.join(BASE_DIR, "legado", "dados.json"), os.path.join(BASE_DIR, "dados.json")]
    caminho = next((c for c in caminhos if os.path.exists(c)), None)
    if not caminho:
        print("Arquivo dados.json não encontrado em legado/ nem na raiz.")
        return
    with open(caminho, "r", encoding="utf-8") as f:
        dados = json.load(f)

    conf_add = pres_add = ignorados = 0
    with conexao() as conn:
        for c in dados.get("confirmacoes", []):
            try:
                nome = validar_nome(c.get("nome"), "Nome", min_len=2)
                digitos, telefone = normalizar_telefone(c.get("telefone"))
            except ErroValidacao:
                ignorados += 1
                continue
            if buscar_confirmacao_por_telefone(conn, digitos):
                ignorados += 1
                continue
            cur = conn.execute(
                "INSERT INTO confirmacoes (nome, telefone, telefone_digitos, email, observacoes) VALUES (?, ?, ?, ?, ?)",
                (nome, telefone, digitos, (c.get("email") or "").strip().lower(), (c.get("observacoes") or "").strip()),
            )
            for a in c.get("acompanhantes", []):
                if (a.get("nome") or "").strip():
                    conn.execute(
                        "INSERT INTO acompanhantes (confirmacao_id, nome, parentesco, faixa_etaria, idade) VALUES (?, ?, ?, ?, ?)",
                        (cur.lastrowid, a["nome"].strip(), a.get("parentesco") or "Outro", a.get("faixa_etaria") or "Adulto", a.get("idade")),
                    )
            conf_add += 1

        for p in dados.get("presentes", []):
            nome = limpar_texto(p.get("nome"), 120)
            if not nome or conn.execute("SELECT 1 FROM presentes WHERE LOWER(nome) = LOWER(?)", (nome,)).fetchone():
                ignorados += 1
                continue
            try:
                imagem = normalizar_imagem_url(p.get("imagem_url"))
            except ErroValidacao:
                imagem = ""
            try:
                link = normalizar_link_loja(p.get("link_externo"))
            except ErroValidacao:
                link = ""
            conn.execute(
                "INSERT INTO presentes (nome, descricao, valor, imagem_url, link_externo, status, presenteado_por, presenteado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    nome,
                    limpar_texto(p.get("descricao"), 500),
                    float(p.get("valor") or 0),
                    imagem,
                    link,
                    "presenteado" if p.get("status") == "presenteado" else "disponivel",
                    p.get("presenteado_por") or "",
                    p.get("presenteado_em") or "",
                ),
            )
            pres_add += 1

    print(f"Importação concluída: {conf_add} confirmações e {pres_add} presentes adicionados; {ignorados} itens ignorados (duplicados/inválidos).")


init_db()

for _aviso in avisos_seguranca():
    app.logger.warning("[SEGURANÇA] %s", _aviso)

@app.after_request
def aplicar_cabecalhos_seguranca(resp):
    resp.headers.setdefault("X-Content-Type-Options", "nosniff")
    resp.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
    resp.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    return resp


if __name__ == "__main__":
    app.run(
        host=os.environ.get("HOST", "127.0.0.1"),
        port=int(os.environ.get("PORT", "5000")),
        debug=_env_bool("FLASK_DEBUG", False),
        threaded=True,
    )
