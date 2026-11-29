-- =========================================================
-- BANCO DE DADOS DO SISTEMA DE CASAMENTO (SQLite)
-- ---------------------------------------------------------
-- Este arquivo é executado a cada inicialização pelo app.py
-- (apenas CREATE ... IF NOT EXISTS, portanto é idempotente).
--
-- Colunas adicionadas depois da primeira versão são criadas
-- automaticamente em bancos antigos por app.py -> init_db()
-- (telefone_digitos, atualizado_em, validado, cliques_loja, idade).
-- =========================================================

CREATE TABLE IF NOT EXISTS app_meta (
    chave TEXT PRIMARY KEY,
    valor TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS confirmacoes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nome TEXT NOT NULL,
    telefone TEXT NOT NULL,                       -- formatado: (45) 99999-9999
    telefone_digitos TEXT NOT NULL DEFAULT '',    -- só dígitos com DDD, usado para evitar duplicidade
    email TEXT DEFAULT '',
    observacoes TEXT DEFAULT '',
    leitura_confirmada INTEGER DEFAULT 1,
    validado INTEGER NOT NULL DEFAULT 0,          -- 1 quando aprovado/conferido pelos noivos no painel ADM
    status_aprovacao TEXT NOT NULL DEFAULT 'pendente', -- 'pendente', 'aprovado' ou 'recusado'
    card_fechado INTEGER NOT NULL DEFAULT 0,      -- 1 quando o card de solicitação foi fechado no painel ADM
    criado_em DATETIME DEFAULT CURRENT_TIMESTAMP,
    atualizado_em TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS acompanhantes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    confirmacao_id INTEGER NOT NULL,
    nome TEXT NOT NULL,
    parentesco TEXT DEFAULT 'Outro',
    faixa_etaria TEXT DEFAULT 'Adulto',           -- 'Adulto' ou 'Criança'
    idade INTEGER DEFAULT NULL,                   -- obrigatório (0-17) quando Criança
    FOREIGN KEY (confirmacao_id) REFERENCES confirmacoes(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS presentes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nome TEXT NOT NULL,
    descricao TEXT DEFAULT '',
    valor REAL NOT NULL DEFAULT 0.0,
    imagem_url TEXT DEFAULT '',                   -- /static/uploads/presentes/<uuid>.<ext> ou https://...
    link_externo TEXT DEFAULT '',                 -- página do produto na loja (https://...)
    status TEXT NOT NULL DEFAULT 'disponivel',    -- 'disponivel' ou 'presenteado'
    presenteado_por TEXT DEFAULT '',
    presenteado_em TEXT DEFAULT '',
    cliques_loja INTEGER NOT NULL DEFAULT 0,      -- quantas vezes convidados abriram a loja
    criado_em DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS padrinhos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nome TEXT NOT NULL,
    papel TEXT NOT NULL DEFAULT 'Padrinho',       -- 'Padrinho', 'Madrinha' ou 'Casal de Padrinhos'
    par_nome TEXT DEFAULT '',
    telefone TEXT NOT NULL DEFAULT '',
    usuario TEXT NOT NULL UNIQUE,                 -- sempre minúsculo (validado no app.py)
    senha_hash TEXT NOT NULL,                     -- hash Werkzeug (scrypt/pbkdf2)
    observacao TEXT DEFAULT '',
    checklist_json TEXT DEFAULT '{"confirmou_convite": false, "escolheu_traje": false, "confirmou_ensaio": false, "retirou_kit": false}',
    ultimo_acesso TEXT DEFAULT '',
    criado_em DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS padrinhos_mensagens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    padrinho_id INTEGER NOT NULL,
    autor TEXT NOT NULL,
    mensagem TEXT NOT NULL,
    criado_em DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (padrinho_id) REFERENCES padrinhos(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS fotos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    categoria TEXT NOT NULL DEFAULT 'casal',      -- 'casal' ou 'casamento' (dia do casamento)
    imagem_url TEXT NOT NULL,                     -- /static/uploads/fotos/<uuid>.<ext> ou https://...
    legenda TEXT NOT NULL DEFAULT '',
    autor TEXT NOT NULL DEFAULT 'Noivos',
    criado_em DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS recados (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nome TEXT NOT NULL,
    telefone TEXT NOT NULL DEFAULT '',
    mensagem TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'ativo',         -- 'ativo' ou 'arquivado' (no ADM: só arquivar/restaurar/excluir, sem edição)
    criado_em DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS uploads_binarios (
    caminho TEXT PRIMARY KEY,
    mime_type TEXT NOT NULL,
    dados BLOB NOT NULL,
    criado_em DATETIME DEFAULT CURRENT_TIMESTAMP
);
