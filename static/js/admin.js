document.addEventListener("DOMContentLoaded", () => {
    let estado = { stats: {}, pessoas: [], presentes: [], padrinhos: [] };

    // ---------- Elementos: presentes ----------
    const modalPresenteEl = document.getElementById("modalCrudPresente");
    const modalPresente = new bootstrap.Modal(modalPresenteEl);
    const formPresente = document.getElementById("formCrudPresente");
    const erroPresente = document.getElementById("erroCrudPresente");
    const inputImagemUrl = document.getElementById("presenteImagem");
    const inputArquivo = document.getElementById("presenteArquivo");
    const zonaUpload = document.getElementById("zonaUploadImagem");
    const previewImg = document.getElementById("previewPresenteImg");
    const textoZona = document.getElementById("textoZonaUpload");
    const statusUpload = document.getElementById("statusUploadImg");
    const btnRemoverImagem = document.getElementById("btnRemoverImagem");
    const inputLink = document.getElementById("presenteLink");
    const btnTestarLink = document.getElementById("btnTestarLink");
    const btnSalvarPresente = document.getElementById("btnSalvarPresente");

    // ---------- Elementos: padrinhos ----------
    const modalPadrinhoEl = document.getElementById("modalCrudPadrinho");
    const modalPadrinho = new bootstrap.Modal(modalPadrinhoEl);
    const formPadrinho = document.getElementById("formCrudPadrinho");
    const erroPadrinho = document.getElementById("erroCrudPadrinho");
    const inputSenhaPadrinho = document.getElementById("padrinhoSenha");

    const inputBusca = document.getElementById("buscaConvidados");

    const TIPOS_IMAGEM = ["image/png", "image/jpeg", "image/webp", "image/gif"];
    const MAX_LADO_IMAGEM = 1600;
    const RE_USUARIO = /^[a-z0-9][a-z0-9._-]{2,29}$/;
    let uploadEmAndamento = false;

    // =========================================================
    // Utilitários
    // =========================================================
    function formatarMoeda(valor) {
        const num = Number(valor) || 0;
        return num.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
    }

    function escaparHtml(str) {
        return String(str ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    }

    function mostrarErro(el, msg) {
        el.textContent = msg;
        el.classList.remove("d-none");
    }

    async function api(url, opcoes = {}) {
        let resp;
        try {
            resp = await fetch(url, { credentials: "same-origin", ...opcoes });
        } catch {
            return { ok: false, data: { erro: "Sem conexão com o servidor. Verifique se o sistema está rodando." } };
        }
        if (resp.status === 401) {
            window.location.href = "/admin/login";
            return { ok: false, data: { erro: "Sessão expirada." } };
        }
        const data = await window.lerJsonSeguro(resp);
        return { ok: resp.ok, data };
    }

    function apiJson(url, method, payload) {
        return api(url, {
            method,
            headers: { "Content-Type": "application/json" },
            body: payload === undefined ? undefined : JSON.stringify(payload),
        });
    }

    function aplicarResumo(data, mensagem) {
        if (data && data.resumo) {
            estado = data.resumo;
            renderizarTudo();
        }
        if (mensagem) window.showToast(mensagem, "success");
    }

    // =========================================================
    // Renderização
    // =========================================================
    function atualizarCards(stats) {
        document.getElementById("statTotalPessoas").textContent = stats.total_pessoas ?? 0;
        document.getElementById("statAdultos").textContent = stats.total_adultos ?? 0;
        document.getElementById("statCriancas").textContent = stats.total_criancas ?? 0;
        document.getElementById("statPresentesDisp").textContent = stats.presentes_disponiveis ?? 0;
        document.getElementById("statPresentesEsc").textContent = stats.presentes_escolhidos ?? 0;

        const elVal = document.getElementById("statConfirmacoesValidadas");
        const elTotConf = document.getElementById("statTotalConfirmacoes");
        if (elVal) elVal.textContent = stats.confirmacoes_validadas ?? 0;
        if (elTotConf) elTotConf.textContent = stats.total_confirmacoes ?? 0;

        const elPend = document.getElementById("badgeCountPendentes");
        const elAprov = document.getElementById("badgeCountAprovados");
        const elRecus = document.getElementById("badgeCountRecusados");
        if (elPend) elPend.textContent = stats.confirmacoes_pendentes ?? 0;
        if (elAprov) elAprov.textContent = stats.confirmacoes_validadas ?? 0;
        if (elRecus) elRecus.textContent = stats.confirmacoes_recusadas ?? 0;

        const alertaSol = document.getElementById("alertaSolicitacoesPendentes");
        if (alertaSol) {
            const pendentes = stats.confirmacoes_pendentes || 0;
            const qtdEl = document.getElementById("qtdSolicitacoesPendentes");
            if (qtdEl) qtdEl.textContent = pendentes;
            alertaSol.classList.toggle("d-none", pendentes === 0);
        }

        const elFotosCasal = document.getElementById("countFotosCasal");
        const elFotosCas = document.getElementById("countFotosCasamento");
        if (elFotosCasal) elFotosCasal.textContent = stats.total_fotos_casal ?? 0;
        if (elFotosCas) elFotosCas.textContent = stats.total_fotos_casamento ?? 0;

        const elRecAtivos = document.getElementById("countRecadosAtivos");
        const elRecArq = document.getElementById("countRecadosArquivados");
        if (elRecAtivos) elRecAtivos.textContent = stats.recados_ativos ?? 0;
        if (elRecArq) elRecArq.textContent = stats.recados_arquivados ?? 0;

        const alerta = document.getElementById("alertaDuplicados");
        if (alerta) {
            const qtd = stats.confirmacoes_duplicadas || 0;
            document.getElementById("qtdDuplicados").textContent = qtd;
            alerta.classList.toggle("d-none", qtd === 0);
        }
    }

    function classificarVinculoFamilia(parentescoBruto) {
        const p = (parentescoBruto || "")
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .toLowerCase()
            .trim();
        if (["pai", "mae", "irmao", "irma", "conjuge/parceiro(a)", "filho(a)", "esposo", "esposa", "marido", "noivo", "noiva"].includes(p)) {
            return "familia_nuclear";
        }
        if (/(tio|tia|primo|prima|avo|sobrinh|cunhad|sogr|genro|nora|padrast|madrast|entead|neto|neta|bisav|familia|parente)/.test(p)) {
            return "parentes_ext";
        }
        return "amigos_outros";
    }

    function renderizarConvidados() {
        const tbody = document.getElementById("tbodyConvidados");
        const termo = (inputBusca.value || "").trim().toLowerCase();
        const filtroTipo = document.getElementById("filtroTipoConvidado")?.value || "todos";
        const filtroFamilia = document.getElementById("filtroFamiliaConvidado")?.value || "todos";
        const filtroFaixa = document.getElementById("filtroFaixaConvidado")?.value || "todos";
        const filtroStatus = document.getElementById("filtroStatusConvidado")?.value || "todos";
        const ordenacao = document.getElementById("ordenacaoConvidados")?.value || "numero_asc";

        const iconeOrd = document.getElementById("iconeOrdenarNome");
        if (iconeOrd) {
            if (ordenacao === "az") {
                iconeOrd.className = "bi bi-sort-alpha-down text-gold ms-1";
            } else if (ordenacao === "za") {
                iconeOrd.className = "bi bi-sort-alpha-up-alt text-gold ms-1";
            } else {
                iconeOrd.className = "bi bi-arrow-down-up text-muted ms-1";
            }
        }
        const iconeNum = document.getElementById("iconeOrdenarNumero");
        if (iconeNum) {
            iconeNum.className =
                ordenacao === "numero_asc"
                    ? "bi bi-sort-numeric-down text-gold ms-1"
                    : "bi bi-sort-numeric-down text-muted ms-1";
        }

        const filtrados = (estado.pessoas || []).filter((p) => {
            if (filtroTipo !== "todos") {
                if (filtroTipo === "Padrinho") {
                    if (!p.eh_padrinho && p.tipo !== "Padrinho") return false;
                } else if (p.tipo !== filtroTipo && p.tipo_base !== filtroTipo) {
                    return false;
                }
            }
            if (filtroFaixa !== "todos" && p.faixa_etaria !== filtroFaixa) return false;

            if (filtroFamilia !== "todos") {
                if (p.tipo_base === "Titular" || p.tipo === "Titular") {
                    // Se filtrar por parentesco específico, verifica se o titular possui acompanhantes daquela categoria
                    const conf = (estado.confirmacoes || []).find((c) => c.id === p.registro_id);
                    const acomps = conf?.acompanhantes || [];
                    if (filtroFamilia === "somente_familia") {
                        const temFam = acomps.some((a) => classificarVinculoFamilia(a.parentesco) !== "amigos_outros");
                        if (!temFam) return false;
                    } else if (filtroFamilia === "familia_nuclear") {
                        const temNuc = acomps.some((a) => classificarVinculoFamilia(a.parentesco) === "familia_nuclear");
                        if (!temNuc) return false;
                    } else if (filtroFamilia === "parentes_ext") {
                        const temExt = acomps.some((a) => classificarVinculoFamilia(a.parentesco) === "parentes_ext");
                        if (!temExt) return false;
                    } else if (filtroFamilia === "amigos_outros") {
                        const temAmi = acomps.some((a) => classificarVinculoFamilia(a.parentesco) === "amigos_outros");
                        if (!temAmi && acomps.length > 0) return false;
                    }
                } else {
                    const cat = classificarVinculoFamilia(p.parentesco);
                    if (filtroFamilia === "somente_familia" && cat === "amigos_outros") return false;
                    if (filtroFamilia === "familia_nuclear" && cat !== "familia_nuclear") return false;
                    if (filtroFamilia === "parentes_ext" && cat !== "parentes_ext") return false;
                    if (filtroFamilia === "amigos_outros" && cat !== "amigos_outros") return false;
                }
            }

            const st = p.status_aprovacao || (p.validado ? "aprovado" : "pendente");
            if (filtroStatus === "com_obs") {
                const obsLimpa = (p.observacoes || "").trim().toLowerCase();
                if (!obsLimpa || obsLimpa === "nenhum" || obsLimpa === "nenhuma" || obsLimpa === "-") return false;
            } else if (filtroStatus !== "todos" && st !== filtroStatus) {
                return false;
            }

            if (!termo) return true;
            const texto = `#${p.numero_convidado || ""} ${p.nome} ${p.tipo} ${p.parentesco} ${p.vinculado_a} ${p.faixa_etaria} ${p.telefone} ${p.email || ""} ${p.observacoes}`.toLowerCase();
            return texto.includes(termo);
        });

        if (ordenacao === "numero_asc") {
            filtrados.sort((a, b) => (Number(a.numero_convidado) || 0) - (Number(b.numero_convidado) || 0));
        } else if (ordenacao === "az") {
            filtrados.sort((a, b) => (a.nome || "").localeCompare(b.nome || "", "pt-BR", { sensitivity: "base" }));
        } else if (ordenacao === "za") {
            filtrados.sort((a, b) => (b.nome || "").localeCompare(a.nome || "", "pt-BR", { sensitivity: "base" }));
        }

        if (filtrados.length === 0) {
            tbody.innerHTML = `<tr><td colspan="10" class="text-center py-4 text-muted">Nenhum convidado encontrado com os filtros selecionados.</td></tr>`;
            return;
        }

        tbody.innerHTML = filtrados
            .map((p) => {
                const ehPad = !!(p.eh_padrinho || p.tipo === "Padrinho");
                const ehTitular = p.tipo_base === "Titular" || p.tipo === "Titular";

                let badgeTipo = ehPad
                    ? '<span class="badge badge-padrinho-verde" style="background-color: #6B7B54; color: #fff;"><i class="bi bi-stars me-1"></i>Padrinho</span>'
                    : ehTitular
                        ? '<span class="badge bg-dark">Titular</span>'
                        : '<span class="badge bg-light text-dark border">Acompanhante</span>';
                if (ehTitular && p.duplicado) {
                    badgeTipo += ' <span class="badge bg-warning text-dark" title="Há mais de uma confirmação com este WhatsApp">Duplicado</span>';
                }

                let badgeFaixa = '<span class="badge bg-secondary-subtle text-secondary-emphasis">Adulto</span>';
                if (p.faixa_etaria === "Criança") {
                    const temIdade = p.idade !== null && p.idade !== undefined;
                    const textoIdade = temIdade ? ` (${p.idade} ${Number(p.idade) === 1 ? "ano" : "anos"})` : "";
                    const regraBuffet = temIdade
                        ? Number(p.idade) <= 5
                            ? ' <span class="badge bg-success-subtle text-success-emphasis">Isento</span>'
                            : ' <span class="badge bg-warning-subtle text-warning-emphasis">Meia/Pagante</span>'
                        : "";
                    badgeFaixa = `<span class="badge bg-info-subtle text-info-emphasis">Criança${textoIdade}</span>${regraBuffet}`;
                }

                const st = p.status_aprovacao || (p.validado ? "aprovado" : "pendente");
                let badgeValidacao = "";
                if (ehTitular) {
                    if (st === "aprovado") {
                        badgeValidacao = `<span class="badge bg-success"><i class="bi bi-check2-circle me-1"></i>Aprovado</span>`;
                    } else if (st === "recusado") {
                        badgeValidacao = `<span class="badge bg-danger"><i class="bi bi-x-circle me-1"></i>Recusado</span>`;
                    } else {
                        badgeValidacao = `<span class="badge bg-warning text-dark"><i class="bi bi-hourglass-split me-1"></i>Aguardando aprovação</span>`;
                    }
                    if (p.whatsapp_retorno_url) {
                        badgeValidacao += ` <a href="${escaparHtml(p.whatsapp_retorno_url)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-outline-success py-0 px-2 ms-1" title="Enviar confirmação dos nomes aprovados no WhatsApp da pessoa"><i class="bi bi-whatsapp"></i></a>`;
                    }
                } else {
                    badgeValidacao =
                        st === "aprovado"
                            ? '<span class="badge bg-success-subtle text-success-emphasis">Aprovado c/ titular</span>'
                            : st === "recusado"
                                ? '<span class="badge bg-danger-subtle text-danger-emphasis">Recusado</span>'
                                : '<span class="badge bg-warning-subtle text-warning-emphasis">Pendente</span>';
                }

                const btnPadrinho = `<button type="button" class="btn btn-sm btn-outline-gold btn-promover-padrinho-rapido me-1"
                    data-conf-id="${escaparHtml(p.registro_id)}"
                    data-acomp-id="${escaparHtml(p.acompanhante_id ?? "")}"
                    title="Promover a Padrinho / Madrinha e enviar Login no WhatsApp">
                    <i class="bi bi-stars"></i>
                </button>`;

                const btnEditar = `<button type="button" class="btn btn-sm btn-outline-secondary btn-edit-convidado me-1"
                    data-conf-id="${escaparHtml(p.registro_id)}"
                    data-acomp-id="${escaparHtml(p.acompanhante_id ?? "")}"
                    title="Editar nome, telefone ou dados desta pessoa">
                    <i class="bi bi-pencil"></i>
                </button>`;

                const btnExcluir = p.acompanhante_id
                    ? `<button type="button" class="btn btn-sm btn-outline-danger btn-del-acomp"
                               data-conf-id="${escaparHtml(p.registro_id)}" data-acomp-id="${escaparHtml(p.acompanhante_id)}"
                               data-nome="${escaparHtml(p.nome)}" title="Remover acompanhante"><i class="bi bi-trash"></i></button>`
                    : `<button type="button" class="btn btn-sm btn-outline-danger btn-del-conf"
                               data-conf-id="${escaparHtml(p.registro_id)}" data-nome="${escaparHtml(p.nome)}"
                               title="Excluir titular e seus acompanhantes"><i class="bi bi-trash"></i></button>`;

                const emailLinha = ehTitular && p.email ? `<div class="small text-muted">${escaparHtml(p.email)}</div>` : "";
                const corNumero = ehPad ? "#6B7B54" : "var(--gold)";
                const classeNumero = ehPad ? "badge-padrinho-verde" : "bg-gold";
                const numBadge = `<span class="badge rounded-pill ${classeNumero} text-white" style="background-color: ${corNumero};">#${escaparHtml(p.numero_convidado || "-")}</span>`;

                return `
                    <tr class="admin-convidado-row">
                        <td data-label="Nº">${numBadge}</td>
                        <td data-label="Nome" class="fw-medium text-md-start">${escaparHtml(p.nome)}${emailLinha}</td>
                        <td data-label="Tipo">${badgeTipo}</td>
                        <td data-label="Parentesco">${escaparHtml(p.parentesco)}</td>
                        <td data-label="Vinculado a">${escaparHtml(p.vinculado_a)}</td>
                        <td data-label="Faixa Etária">${badgeFaixa}</td>
                        <td data-label="Telefone" class="text-nowrap">${escaparHtml(p.telefone)}</td>
                        <td data-label="Conferência">${badgeValidacao}</td>
                        <td data-label="Observações" class="small text-muted">${escaparHtml(p.observacoes || "-")}</td>
                        <td data-label="Ações" class="text-nowrap">${btnPadrinho}${btnEditar}${btnExcluir}</td>
                    </tr>`;
            })
            .join("");
    }

    function renderizarPresentes() {
        const tbody = document.getElementById("tbodyPresentes");

        if (estado.presentes.length === 0) {
            tbody.innerHTML = `<tr><td colspan="6" class="text-center py-4 text-muted">Nenhum presente cadastrado.</td></tr>`;
            return;
        }

        tbody.innerHTML = estado.presentes
            .map((item) => {
                const isDisponivel = item.status === "disponivel";
                const statusBadge = isDisponivel
                    ? '<span class="badge bg-success-subtle text-success-emphasis">Disponível</span>'
                    : '<span class="badge bg-secondary">Já presenteado</span>';

                const quemPresenteou = item.presenteado_por
                    ? `<div>${escaparHtml(item.presenteado_por)}</div><small class="text-muted">${escaparHtml(item.presenteado_em || "")}</small>`
                    : '<span class="text-muted">-</span>';

                const loja = item.loja_url
                    ? `<a href="${escaparHtml(item.link_externo)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-outline-secondary" title="${escaparHtml(item.link_externo)}">
                           <i class="bi bi-shop"></i></a>
                       <div class="small text-muted mt-1">${Number(item.cliques_loja || 0)} clique(s)</div>`
                    : item.link_externo
                        ? '<span class="badge bg-danger-subtle text-danger-emphasis" title="Link inválido — edite o presente">Link inválido</span>'
                        : '<span class="text-muted small">—</span>';

                const semFoto = !item.imagem_url
                    ? '<span class="badge bg-light text-muted border ms-1" title="Sem foto cadastrada">sem foto</span>'
                    : "";

                const btnLiberar = !isDisponivel
                    ? `<button type="button" class="btn btn-sm btn-outline-warning btn-liberar-presente" data-id="${escaparHtml(item.id)}" title="Liberar reserva">
                           <i class="bi bi-arrow-counterclockwise"></i></button>`
                    : "";

                return `
                    <tr class="admin-mobile-card-row">
                        <td data-label="Presente">
                            <div class="d-flex align-items-center gap-2 text-start">
                                <img src="${escaparHtml(item.imagem_src || window.FALLBACK_GIFT_SVG)}" alt="${escaparHtml(item.nome)}"
                                     class="admin-gift-thumb" data-fallback="gift" referrerpolicy="no-referrer" loading="lazy">
                                <div>
                                    <div class="fw-medium">${escaparHtml(item.nome)}${semFoto}</div>
                                    <small class="text-muted">${escaparHtml(item.descricao)}</small>
                                </div>
                            </div>
                        </td>
                        <td data-label="Valor" class="fw-semibold text-nowrap">${formatarMoeda(item.valor)}</td>
                        <td data-label="Loja">${loja}</td>
                        <td data-label="Status">${statusBadge}</td>
                        <td data-label="Presenteado por">${quemPresenteou}</td>
                        <td data-label="Ações" class="text-end text-nowrap">
                            ${btnLiberar}
                            <button type="button" class="btn btn-sm btn-outline-secondary btn-editar-presente" data-id="${escaparHtml(item.id)}" title="Editar">
                                <i class="bi bi-pencil"></i></button>
                            <button type="button" class="btn btn-sm btn-outline-danger btn-excluir-presente" data-id="${escaparHtml(item.id)}"
                                    data-nome="${escaparHtml(item.nome)}" title="Excluir"><i class="bi bi-trash"></i></button>
                        </td>
                    </tr>`;
            })
            .join("");
    }

    function renderizarPadrinhos() {
        const tbody = document.getElementById("tbodyPadrinhos");
        const lista = estado.padrinhos || [];

        if (lista.length === 0) {
            tbody.innerHTML = `<tr><td colspan="7" class="text-center py-4 text-muted">Nenhum padrinho cadastrado. Clique em "Cadastrar Padrinho / Madrinha".</td></tr>`;
            return;
        }

        tbody.innerHTML = lista
            .map((p) => {
                const chk = p.checklist || {};
                const total = 4;
                const feitos = ["confirmou_convite", "escolheu_traje", "confirmou_ensaio", "retirou_kit"].filter((k) => chk[k]).length;
                const corChk = feitos === total ? "bg-success" : feitos > 0 ? "bg-warning text-dark" : "bg-light text-dark border";

                return `
                    <tr class="admin-mobile-card-row">
                        <td data-label="Nome" class="fw-medium">${escaparHtml(p.nome)}</td>
                        <td data-label="Papel">${escaparHtml(p.papel)}</td>
                        <td data-label="Par no Altar">${escaparHtml(p.par_nome || "-")}</td>
                        <td data-label="Login"><code>${escaparHtml(p.usuario)}</code></td>
                        <td data-label="Checklist"><span class="badge ${corChk}">${feitos}/${total}</span></td>
                        <td data-label="Último Acesso" class="small text-muted">${escaparHtml(p.ultimo_acesso || "Nunca acessou")}</td>
                        <td data-label="Ações" class="text-end text-nowrap">
                            <button type="button" class="btn btn-sm btn-outline-secondary btn-editar-padrinho" data-id="${escaparHtml(p.id)}" title="Editar">
                                <i class="bi bi-pencil"></i></button>
                            <button type="button" class="btn btn-sm btn-outline-danger btn-excluir-padrinho" data-id="${escaparHtml(p.id)}"
                                    data-nome="${escaparHtml(p.nome)}" title="Excluir"><i class="bi bi-trash"></i></button>
                        </td>
                    </tr>`;
            })
            .join("");
    }

    let filtroCategoriaFoto = "todas";

    function renderizarFotos() {
        const grid = document.getElementById("gridAdminFotos");
        if (!grid) return;
        const todas = estado.fotos || [];
        const lista = filtroCategoriaFoto === "todas" ? todas : todas.filter((f) => f.categoria === filtroCategoriaFoto);

        if (lista.length === 0) {
            grid.innerHTML = `<div class="col-12 text-center py-4 text-muted">Nenhuma foto cadastrada nesta seção.</div>`;
            return;
        }

        grid.innerHTML = lista
            .map((f) => {
                const badgeCat =
                    f.categoria === "casal"
                        ? '<span class="badge bg-gold text-white" style="background-color: var(--gold);">Casal</span>'
                        : '<span class="badge bg-dark">Dia do Casamento</span>';
                return `
                    <div class="col-sm-6 col-md-4">
                        <div class="border rounded-3 overflow-hidden bg-white h-100 d-flex flex-column">
                            <div style="height: 150px; background: #faf7f2; overflow: hidden;">
                                <img src="${escaparHtml(f.imagem_src)}" alt="${escaparHtml(f.legenda || "")}" style="width:100%; height:100%; object-fit:cover;" loading="lazy" data-fallback="gift">
                            </div>
                            <div class="p-2 flex-grow-1 d-flex flex-column justify-content-between">
                                <div>
                                    <div class="d-flex justify-content-between align-items-center mb-1">
                                        ${badgeCat}
                                        <small class="text-muted" style="font-size:0.7rem;">${escaparHtml(f.criado_em || "")}</small>
                                    </div>
                                    <div class="small fw-medium text-truncate">${escaparHtml(f.legenda || "Sem legenda")}</div>
                                    <div class="text-muted" style="font-size:0.72rem;">Por: ${escaparHtml(f.autor || "Noivos")}</div>
                                </div>
                                <button type="button" class="btn btn-sm btn-outline-danger w-100 mt-2 btn-excluir-foto" data-id="${escaparHtml(f.id)}">
                                    <i class="bi bi-trash me-1"></i>Excluir
                                </button>
                            </div>
                        </div>
                    </div>`;
            })
            .join("");
    }

    function renderizarRecados() {
        const tbody = document.getElementById("tbodyRecados");
        if (!tbody) return;
        const lista = estado.recados || [];

        if (lista.length === 0) {
            tbody.innerHTML = `<tr><td colspan="5" class="text-center py-4 text-muted">Nenhum recado recebido no mural ainda.</td></tr>`;
            return;
        }

        tbody.innerHTML = lista
            .map((r) => {
                const isAtivo = r.status === "ativo";
                const badgeStatus = isAtivo
                    ? '<span class="badge bg-success-subtle text-success-emphasis">Visível no Mural</span>'
                    : '<span class="badge bg-secondary">Arquivado</span>';
                const btnStatus = isAtivo
                    ? `<button type="button" class="btn btn-sm btn-outline-secondary btn-status-recado" data-id="${escaparHtml(r.id)}" data-status="arquivado" title="Arquivar recado (ocultar do mural)">
                           <i class="bi bi-archive me-1"></i>Arquivar
                       </button>`
                    : `<button type="button" class="btn btn-sm btn-outline-success btn-status-recado" data-id="${escaparHtml(r.id)}" data-status="ativo" title="Voltar recado para o mural">
                           <i class="bi bi-arrow-counterclockwise me-1"></i>Voltar ao Mural
                       </button>`;

                const telHtml = r.telefone
                    ? `<div class="small text-muted"><i class="bi bi-whatsapp text-success me-1"></i>${escaparHtml(r.telefone)}</div>`
                    : "";

                return `
                    <tr class="admin-mobile-card-row">
                        <td data-label="Autor" class="text-nowrap">
                            <div class="fw-medium">${escaparHtml(r.nome)}</div>
                            ${telHtml}
                        </td>
                        <td data-label="Mensagem" class="small fst-italic">"${escaparHtml(r.mensagem)}"</td>
                        <td data-label="Data" class="small text-muted text-nowrap">${escaparHtml(r.criado_em || "")}</td>
                        <td data-label="Status">${badgeStatus}</td>
                        <td data-label="Ações" class="text-end text-nowrap">
                            ${btnStatus}
                            <button type="button" class="btn btn-sm btn-outline-danger btn-excluir-recado ms-1" data-id="${escaparHtml(r.id)}" data-nome="${escaparHtml(r.nome)}" title="Excluir permanentemente">
                                <i class="bi bi-trash"></i>
                            </button>
                        </td>
                    </tr>`;
            })
            .join("");
    }

    function renderizarConfiguracoes() {
        const cfg = estado.config || {};
        const switchFotos = document.getElementById("switchFotosCasamento");
        const labelStatus = document.getElementById("labelStatusFotosCasamento");
        const subStatus = document.getElementById("subStatusFotosCasamento");
        if (switchFotos) {
            const liberado = !!cfg.fotos_casamento_liberadas;
            switchFotos.checked = liberado;
            if (labelStatus) labelStatus.textContent = liberado ? "Postagem Liberada no Site" : "Postagem Bloqueada";
            if (subStatus) {
                subStatus.textContent = liberado
                    ? "Convidados podem enviar fotos na seção Dia do Casamento."
                    : "Apenas os noivos podem postar fotos no momento.";
            }
        }

        const setVal = (id, val) => {
            const el = document.getElementById(id);
            if (el && document.activeElement !== el) el.value = val ?? "";
        };

        setVal("historiaTitulo", cfg.historia_titulo || "Nossa História");
        setVal("historiaSubtitulo", cfg.historia_subtitulo || "");
        setVal("historiaTexto", cfg.historia_texto || "");

        setVal("cfgWhatsapp", cfg.whatsapp_formatado || cfg.whatsapp_noivos || "");
        setVal("cfgChavePix", cfg.chave_pix || "");
        setVal("cfgLocalNome", cfg.local || "");
        setVal("cfgEndereco", cfg.endereco || "");
        setVal("cfgReferencia", cfg.referencia || "");
        setVal("cfgMapsUrl", cfg.maps_url || "");
        setVal("cfgWazeUrl", cfg.waze_url || "");
        setVal("cfgMapsEmbed", cfg.maps_embed_base || "");

        const prevWa = document.getElementById("previewWaMeLink");
        if (prevWa && cfg.whatsapp_noivos) {
            prevWa.textContent = `https://wa.me/${cfg.whatsapp_noivos}`;
        }
    }

    let mostrarCardsFechados = false;
    let filtroStatusSolicitacao = "pendente";

    function renderizarNotificacoesObservacoes() {
        const container = document.getElementById("listaNotificacoesObservacoes");
        const badgeCount = document.getElementById("badgeCountObservacoes");
        if (!container) return;

        const termo = (document.getElementById("buscaObservacoes")?.value || "").trim().toLowerCase();
        const todasComObs = (estado.confirmacoes || []).filter((c) => {
            const obs = (c.observacoes || "").trim();
            if (!obs) return false;
            const obsLow = obs.toLowerCase();
            if (obsLow === "nenhum" || obsLow === "nenhuma" || obsLow === "-" || obsLow === "nao" || obsLow === "não") return false;
            return true;
        });

        if (badgeCount) badgeCount.textContent = todasComObs.length;

        const filtradas = todasComObs.filter((c) => {
            if (!termo) return true;
            return `${c.nome} ${c.telefone} ${c.observacoes}`.toLowerCase().includes(termo);
        });

        if (filtradas.length === 0) {
            container.innerHTML = `<div class="col-12 text-center py-3 text-muted small">Nenhuma observação importante registrada até o momento.</div>`;
            return;
        }

        container.innerHTML = filtradas
            .map((c) => {
                const qtdAcomp = (c.acompanhantes || []).length;
                const infoAcomp = qtdAcomp > 0 ? `+ ${qtdAcomp} acompanhante(s)` : "Sem acompanhantes";
                return `
                    <div class="col-md-6 col-lg-4">
                        <div class="p-3 rounded-3 border bg-warning-subtle border-warning-subtle h-100 d-flex flex-column justify-content-between">
                            <div>
                                <div class="d-flex justify-content-between align-items-start gap-2 mb-1">
                                    <div class="fw-bold text-dark">${escaparHtml(c.nome)}</div>
                                    <button type="button" class="btn btn-sm btn-outline-secondary py-0 px-2 btn-edit-convidado"
                                            data-conf-id="${escaparHtml(c.id)}" data-acomp-id="" title="Editar titular / observação">
                                        <i class="bi bi-pencil"></i>
                                    </button>
                                </div>
                                <div class="small text-muted mb-2">
                                    <i class="bi bi-whatsapp text-success me-1"></i>${escaparHtml(c.telefone)} &bull; ${infoAcomp}
                                </div>
                                <div class="p-2 rounded bg-white border small text-dark">
                                    <i class="bi bi-exclamation-circle-fill text-warning me-1"></i>
                                    <strong>Obs:</strong> ${escaparHtml(c.observacoes)}
                                </div>
                            </div>
                        </div>
                    </div>`;
            })
            .join("");
    }

    function renderizarSolicitacoes() {
        const container = document.getElementById("listaCardsConfirmacoes");
        if (!container) return;
        const todas = estado.confirmacoes || [];
        const fechadosCount = todas.filter((c) => c.card_fechado).length;

        const btnToggle = document.getElementById("btnToggleCardsFechados");
        const spanCountFechados = document.getElementById("countCardsFechados");
        if (spanCountFechados) spanCountFechados.textContent = fechadosCount;
        if (btnToggle) {
            btnToggle.classList.toggle("d-none", fechadosCount === 0);
            btnToggle.innerHTML = mostrarCardsFechados
                ? `<i class="bi bi-eye-slash me-1"></i>Ocultar Fechados (${fechadosCount})`
                : `<i class="bi bi-eye me-1"></i>Mostrar Fechados (${fechadosCount})`;
        }

        let lista = mostrarCardsFechados ? todas : todas.filter((c) => !c.card_fechado);
        if (filtroStatusSolicitacao !== "todos") {
            lista = lista.filter((c) => {
                const st = c.status_aprovacao || (c.validado ? "aprovado" : "pendente");
                return st === filtroStatusSolicitacao;
            });
        }

        if (lista.length === 0) {
            const msgVazio =
                filtroStatusSolicitacao === "pendente"
                    ? 'Nenhuma solicitação <strong>pendente</strong> no momento! Clique em "Aprovados" ou "Todos" acima caso queira revisar confirmações já aprovadas.'
                    : fechadosCount > 0
                        ? 'Nenhum pedido neste filtro. Clique em "Mostrar Fechados" acima caso queira rever cards ocultados.'
                        : "Nenhuma solicitação encontrada para este filtro.";
            container.innerHTML = `<div class="col-12 text-center py-4 text-muted">${msgVazio}</div>`;
            return;
        }

        container.innerHTML = lista
            .map((c) => {
                const st = c.status_aprovacao || (c.validado ? "aprovado" : "pendente");
                const badgeStatus =
                    st === "aprovado"
                        ? '<span class="badge bg-success"><i class="bi bi-check-circle me-1"></i>Acesso Aprovado</span>'
                        : st === "recusado"
                            ? '<span class="badge bg-danger"><i class="bi bi-x-circle me-1"></i>Acesso Recusado</span>'
                            : '<span class="badge bg-warning text-dark"><i class="bi bi-bell-fill me-1"></i>Pendente de Aprovação</span>';

                const btnFecharCard = c.card_fechado
                    ? `<button type="button" class="btn btn-sm btn-outline-secondary py-0 px-2 btn-fechar-card-solicitacao"
                               data-conf-id="${escaparHtml(c.id)}" data-fechado="0" title="Restaurar este card para a fila">
                           <i class="bi bi-arrow-counterclockwise"></i>
                       </button>`
                    : `<button type="button" class="btn btn-sm btn-outline-secondary py-0 px-2 btn-fechar-card-solicitacao"
                               data-conf-id="${escaparHtml(c.id)}" data-fechado="1" title="Fechar/ocultar este card da fila (mantém o convidado na tabela)">
                           <i class="bi bi-x-lg"></i>
                       </button>`;

                const acompsHtml =
                    (c.acompanhantes || []).length === 0
                        ? '<div class="small text-muted fst-italic">Sem acompanhantes (apenas o titular).</div>'
                        : `<div class="small fw-semibold text-muted mb-1">Acompanhantes incluídos no pedido (remova quem não for convidado antes de aprovar):</div>` +
                          c.acompanhantes
                              .map((a) => {
                                  const detIdade =
                                      a.faixa_etaria === "Criança" && a.idade !== null && a.idade !== undefined
                                          ? ` (${a.idade} ${Number(a.idade) === 1 ? "ano" : "anos"})`
                                          : "";
                                  const corNumAcomp = a.eh_padrinho ? "#6B7B54" : "var(--gold)";
                                  const clsNumAcomp = a.eh_padrinho ? "badge-padrinho-verde" : "bg-gold";
                                  const numAcomp = a.numero_convidado ? `<span class="badge rounded-pill ${clsNumAcomp} text-white me-1" style="background-color: ${corNumAcomp};">#${escaparHtml(a.numero_convidado)}</span>` : "";
                                  const badgePadAcomp = a.eh_padrinho ? ' <span class="badge badge-padrinho-verde ms-1" style="background-color: #6B7B54; color: #fff;"><i class="bi bi-stars me-1"></i>Padrinho</span>' : "";
                                  return `
                                    <div class="d-flex justify-content-between align-items-center p-2 rounded border bg-white mb-1">
                                        <div class="small">
                                            ${numAcomp}
                                            <strong>${escaparHtml(a.nome)}</strong>${badgePadAcomp}
                                            <span class="text-muted">(${escaparHtml(a.parentesco)} - ${escaparHtml(a.faixa_etaria)}${detIdade})</span>
                                        </div>
                                        <div class="d-flex gap-1">
                                            <button type="button" class="btn btn-sm btn-outline-secondary py-0 px-2 btn-edit-convidado"
                                                    data-conf-id="${escaparHtml(c.id)}" data-acomp-id="${escaparHtml(a.id)}"
                                                    title="Editar nome ou dados deste acompanhante">
                                                <i class="bi bi-pencil"></i>
                                            </button>
                                            <button type="button" class="btn btn-sm btn-outline-danger py-0 px-2 btn-del-acomp-card"
                                                    data-conf-id="${escaparHtml(c.id)}" data-acomp-id="${escaparHtml(a.id)}" data-nome="${escaparHtml(a.nome)}"
                                                    title="Remover apenas esta pessoa da confirmação">
                                                <i class="bi bi-person-dash me-1"></i>Remover
                                            </button>
                                        </div>
                                    </div>`;
                              })
                              .join("");

                const obsHtml = c.observacoes
                    ? `<div class="small text-muted mt-2"><i class="bi bi-chat-left-text me-1"></i><strong>Obs:</strong> ${escaparHtml(c.observacoes)}</div>`
                    : "";

                const btnWaDireto = c.whatsapp_retorno_url
                    ? `<a href="${escaparHtml(c.whatsapp_retorno_url)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-outline-success">
                           <i class="bi bi-whatsapp me-1"></i>Reenviar WhatsApp com Nomes Liberados
                       </a>`
                    : "";

                const corNumTit = c.eh_padrinho ? "#6B7B54" : "var(--gold)";
                const clsNumTit = c.eh_padrinho ? "badge-padrinho-verde" : "bg-gold";
                const numTit = c.numero_convidado ? `<span class="badge rounded-pill ${clsNumTit} text-white me-1" style="background-color: ${corNumTit};">#${escaparHtml(c.numero_convidado)}</span>` : "";
                const badgeTipoTit = c.eh_padrinho
                    ? '<span class="badge badge-padrinho-verde" style="background-color: #6B7B54; color: #fff;"><i class="bi bi-stars me-1"></i>Padrinho</span>'
                    : '<span class="badge bg-dark">Titular</span>';

                return `
                    <div class="col-md-6">
                        <div class="p-3 rounded-3 border h-100 d-flex flex-column justify-content-between ${st === "pendente" ? "bg-warning-subtle border-warning" : "bg-light"} ${c.card_fechado ? "opacity-75" : ""}">
                            <div>
                                <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
                                    <div>
                                        <div class="fw-bold fs-6">${numTit}${escaparHtml(c.nome)} ${badgeTipoTit}</div>
                                        <div class="small text-muted"><i class="bi bi-whatsapp text-success me-1"></i>${escaparHtml(c.telefone)}</div>
                                    </div>
                                    <div class="d-flex align-items-center gap-1">
                                        ${badgeStatus}
                                        <button type="button" class="btn btn-sm btn-outline-secondary py-0 px-2 btn-edit-convidado"
                                                data-conf-id="${escaparHtml(c.id)}" data-acomp-id="" title="Editar titular">
                                            <i class="bi bi-pencil"></i>
                                        </button>
                                        ${btnFecharCard}
                                    </div>
                                </div>
                                <div class="my-2">
                                    ${acompsHtml}
                                </div>
                                ${obsHtml}
                            </div>

                            <div class="d-flex flex-wrap gap-2 pt-3 mt-2 border-top">
                                <button type="button" class="btn btn-sm btn-success flex-grow-1 btn-acao-solicitacao"
                                        data-conf-id="${escaparHtml(c.id)}" data-acao="aprovar" data-abrir-wa="1">
                                    <i class="bi bi-check2-circle me-1"></i>Aprovar e Avisar no WhatsApp
                                </button>
                                ${
                                    st !== "recusado"
                                        ? `<button type="button" class="btn btn-sm btn-outline-danger btn-acao-solicitacao"
                                                   data-conf-id="${escaparHtml(c.id)}" data-acao="recusar" data-nome="${escaparHtml(c.nome)}">
                                               <i class="bi bi-x-circle me-1"></i>Recusar Acesso
                                           </button>`
                                        : `<button type="button" class="btn btn-sm btn-outline-secondary btn-acao-solicitacao"
                                                   data-conf-id="${escaparHtml(c.id)}" data-acao="pendente">
                                               Reabrir
                                           </button>`
                                }
                                ${st === "aprovado" || st === "recusado" ? btnWaDireto : ""}
                            </div>
                        </div>
                    </div>`;
            })
            .join("");
    }

    function renderizarTudo() {
        atualizarCards(estado.stats || {});
        renderizarSolicitacoes();
        renderizarNotificacoesObservacoes();
        renderizarConvidados();
        renderizarPresentes();
        renderizarPadrinhos();
        renderizarFotos();
        renderizarRecados();
        renderizarConfiguracoes();
    }

    async function carregarDados(mostrarToast = false) {
        const { ok, data } = await api("/api/admin/resumo");
        if (!ok) {
            window.showToast(data.erro || "Erro ao carregar dados.", "danger");
            return;
        }
        estado = data;
        renderizarTudo();
        if (mostrarToast) window.showToast("Dados atualizados.", "dark");
    }

    // =========================================================
    // Convidados (Filtros, Ordenação A-Z / Z-A, Fechar Card e Edição)
    // =========================================================
    inputBusca.addEventListener("input", renderizarConvidados);
    document.getElementById("btnAtualizarDados").addEventListener("click", () => carregarDados(true));

    ["filtroTipoConvidado", "filtroFamiliaConvidado", "filtroFaixaConvidado", "filtroStatusConvidado", "ordenacaoConvidados"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.addEventListener("change", renderizarConvidados);
    });

    document.querySelectorAll(".filtro-status-solicitacao").forEach((btn) => {
        btn.addEventListener("click", () => {
            document.querySelectorAll(".filtro-status-solicitacao").forEach((b) => {
                b.classList.remove("active", "btn-gold");
                b.classList.add("btn-outline-gold");
            });
            btn.classList.add("active", "btn-gold");
            btn.classList.remove("btn-outline-gold");
            filtroStatusSolicitacao = btn.dataset.statusSol || "pendente";
            renderizarSolicitacoes();
        });
    });

    const thOrdenarNumero = document.getElementById("thOrdenarNumero");
    if (thOrdenarNumero) {
        thOrdenarNumero.addEventListener("click", () => {
            const sel = document.getElementById("ordenacaoConvidados");
            if (!sel) return;
            sel.value = "numero_asc";
            renderizarConvidados();
        });
    }

    const thOrdenarNome = document.getElementById("thOrdenarNome");
    if (thOrdenarNome) {
        const alternarOrdemNome = () => {
            const sel = document.getElementById("ordenacaoConvidados");
            if (!sel) return;
            sel.value = sel.value === "az" ? "za" : "az";
            renderizarConvidados();
        };
        thOrdenarNome.addEventListener("click", alternarOrdemNome);
        thOrdenarNome.addEventListener("keydown", (e) => {
            if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                alternarOrdemNome();
            }
        });
    }

    const buscaObservacoes = document.getElementById("buscaObservacoes");
    if (buscaObservacoes) {
        buscaObservacoes.addEventListener("input", renderizarNotificacoesObservacoes);
    }

    const btnToggleCardsFechados = document.getElementById("btnToggleCardsFechados");
    if (btnToggleCardsFechados) {
        btnToggleCardsFechados.addEventListener("click", () => {
            mostrarCardsFechados = !mostrarCardsFechados;
            renderizarSolicitacoes();
        });
    }

    // Modal Editar Convidado (Titular ou Acompanhante)
    const PARENTESCOS_PADRAO_ADM = ["Cônjuge/Parceiro(a)", "Filho(a)", "Pai", "Mãe", "Irmão", "Irmã"];
    const modalEditarConvidadoEl = document.getElementById("modalEditarConvidado");
    const modalEditarConvidado = modalEditarConvidadoEl ? new bootstrap.Modal(modalEditarConvidadoEl) : null;
    const formEditarConvidado = document.getElementById("formEditarConvidado");
    const erroEditarConvidado = document.getElementById("erroEditarConvidado");
    const editFaixaAcomp = document.getElementById("editFaixaAcomp");
    const wrapEditIdadeAcomp = document.getElementById("wrapEditIdadeAcomp");
    const editParentescoAcomp = document.getElementById("editParentescoAcomp");
    const wrapEditParentescoOutro = document.getElementById("wrapEditParentescoOutro");
    const editParentescoOutro = document.getElementById("editParentescoOutro");

    function atualizarVisibilidadeParentescoEdit() {
        if (!editParentescoAcomp || !wrapEditParentescoOutro) return;
        const ehOutro = editParentescoAcomp.value === "Outro";
        wrapEditParentescoOutro.classList.toggle("d-none", !ehOutro);
        if (!ehOutro && editParentescoOutro) editParentescoOutro.value = "";
    }
    if (editParentescoAcomp) editParentescoAcomp.addEventListener("change", atualizarVisibilidadeParentescoEdit);

    function atualizarVisibilidadeIdadeEdit() {
        if (!editFaixaAcomp || !wrapEditIdadeAcomp) return;
        const ehCrianca = editFaixaAcomp.value === "Criança";
        wrapEditIdadeAcomp.classList.toggle("d-none", !ehCrianca);
        if (!ehCrianca) {
            const inp = document.getElementById("editIdadeAcomp");
            if (inp) inp.value = "";
        }
    }
    if (editFaixaAcomp) editFaixaAcomp.addEventListener("change", atualizarVisibilidadeIdadeEdit);

    const checkPromoverPadrinho = document.getElementById("checkPromoverPadrinho");
    const boxCamposPromoverPadrinho = document.getElementById("boxCamposPromoverPadrinho");
    if (checkPromoverPadrinho && boxCamposPromoverPadrinho) {
        checkPromoverPadrinho.addEventListener("change", () => {
            boxCamposPromoverPadrinho.classList.toggle("d-none", !checkPromoverPadrinho.checked);
        });
    }

    function abrirModalEditarConvidado(confId, acompId = "", marcarPromover = false) {
        if (!modalEditarConvidado) return;
        erroEditarConvidado.classList.add("d-none");
        document.getElementById("editConfId").value = confId;
        document.getElementById("editAcompId").value = acompId || "";

        const conf = (estado.confirmacoes || []).find((c) => String(c.id) === String(confId));
        if (!conf) return;

        const grupoTitular = document.getElementById("grupoCamposTitular");
        const grupoAcomp = document.getElementById("grupoCamposAcompanhante");

        if (checkPromoverPadrinho && boxCamposPromoverPadrinho) {
            checkPromoverPadrinho.checked = !!marcarPromover;
            boxCamposPromoverPadrinho.classList.toggle("d-none", !marcarPromover);
            document.getElementById("promoverWhatsappPadrinho").value =
                conf.telefone && conf.telefone !== "Cadastro Manual" ? conf.telefone : "";
            document.getElementById("promoverParPadrinho").value = "";
            document.getElementById("promoverObsPadrinho").value = "";
        }

        if (acompId) {
            const acomp = (conf.acompanhantes || []).find((a) => String(a.id) === String(acompId));
            if (!acomp) return;
            document.getElementById("modalEditarConvidadoLabel").textContent = marcarPromover
                ? "Promover Acompanhante a Padrinho"
                : "Editar Acompanhante";
            document.getElementById("editNomeConvidado").value = acomp.nome || "";
            const parAtual = acomp.parentesco || "Outro";
            if (PARENTESCOS_PADRAO_ADM.includes(parAtual)) {
                editParentescoAcomp.value = parAtual;
                if (editParentescoOutro) editParentescoOutro.value = "";
            } else {
                editParentescoAcomp.value = "Outro";
                if (editParentescoOutro) editParentescoOutro.value = parAtual === "Outro" ? "" : parAtual;
            }
            document.getElementById("editFaixaAcomp").value = acomp.faixa_etaria || "Adulto";
            document.getElementById("editIdadeAcomp").value = acomp.idade ?? "";
            grupoTitular.classList.add("d-none");
            grupoAcomp.classList.remove("d-none");
            atualizarVisibilidadeParentescoEdit();
            atualizarVisibilidadeIdadeEdit();
        } else {
            document.getElementById("modalEditarConvidadoLabel").textContent = marcarPromover
                ? "Promover Convidado a Padrinho"
                : "Editar Convidado Titular";
            document.getElementById("editNomeConvidado").value = conf.nome || "";
            document.getElementById("editTelefoneConvidado").value = conf.telefone === "Cadastro Manual" ? "" : conf.telefone || "";
            document.getElementById("editEmailConvidado").value = conf.email || "";
            document.getElementById("editObsConvidado").value = conf.observacoes || "";
            grupoTitular.classList.remove("d-none");
            grupoAcomp.classList.add("d-none");
        }
        modalEditarConvidado.show();
    }

    if (formEditarConvidado) {
        formEditarConvidado.addEventListener("submit", async (e) => {
            e.preventDefault();
            erroEditarConvidado.classList.add("d-none");
            const confId = document.getElementById("editConfId").value;
            const acompId = document.getElementById("editAcompId").value;
            const nome = document.getElementById("editNomeConvidado").value.trim();

            if (nome.length < 2) {
                return mostrarErro(erroEditarConvidado, "Informe o nome completo (mínimo 2 letras).");
            }

            const btn = document.getElementById("btnSalvarEdicaoConvidado");
            btn.disabled = true;

            let resp;
            if (acompId) {
                const faixa = document.getElementById("editFaixaAcomp").value;
                const idadeStr = document.getElementById("editIdadeAcomp").value.trim();
                const parSel = editParentescoAcomp.value;
                const parOutro = (editParentescoOutro?.value || "").trim();
                if (parSel === "Outro" && parOutro.length < 2) {
                    btn.disabled = false;
                    return mostrarErro(erroEditarConvidado, "Especifique qual é o parentesco/vínculo (ex.: Primo, Tia, Amigo).");
                }
                resp = await apiJson(`/api/admin/confirmacoes/${confId}/acompanhantes/${acompId}`, "PUT", {
                    nome,
                    parentesco: parSel === "Outro" ? parOutro : parSel,
                    parentesco_outro: parOutro,
                    faixa_etaria: faixa,
                    idade: faixa === "Criança" && idadeStr !== "" ? Number(idadeStr) : null,
                });
            } else {
                resp = await apiJson(`/api/admin/confirmacoes/${confId}`, "PUT", {
                    nome,
                    telefone: document.getElementById("editTelefoneConvidado").value.trim(),
                    email: document.getElementById("editEmailConvidado").value.trim(),
                    observacoes: document.getElementById("editObsConvidado").value.trim(),
                });
            }

            if (!resp.ok) {
                btn.disabled = false;
                return mostrarErro(erroEditarConvidado, resp.data.erro || "Erro ao salvar alterações.");
            }

            const promoverAtivo = checkPromoverPadrinho && checkPromoverPadrinho.checked;
            if (!promoverAtivo) {
                btn.disabled = false;
                modalEditarConvidado.hide();
                aplicarResumo(resp.data, "Dados do convidado atualizados com sucesso!");
                return;
            }

            const telPadrinho =
                (document.getElementById("promoverWhatsappPadrinho")?.value || "").trim() ||
                (!acompId ? document.getElementById("editTelefoneConvidado").value.trim() : "");

            const respPad = await apiJson("/api/admin/padrinhos/promover", "POST", {
                nome,
                papel: document.getElementById("promoverPapelPadrinho")?.value || "Padrinho",
                par_nome: (document.getElementById("promoverParPadrinho")?.value || "").trim(),
                observacao: (document.getElementById("promoverObsPadrinho")?.value || "").trim(),
                telefone: telPadrinho,
            });
            btn.disabled = false;

            if (!respPad.ok) {
                return mostrarErro(erroEditarConvidado, respPad.data.erro || "Erro ao promover a padrinho.");
            }

            modalEditarConvidado.hide();
            aplicarResumo(respPad.data, `${nome} foi promovido(a) a Padrinho/Madrinha!`);

            if (respPad.data.whatsapp_padrinho_url) {
                await window.confirmarAcao(
                    `Acesso de ${nome} criado com sucesso!\nUsuário: ${respPad.data.usuario} | Senha: ${respPad.data.senha_criada}\n\nClique abaixo para enviar o convite oficial com Login e Senha no WhatsApp da pessoa.`,
                    {
                        titulo: "Padrinho Criado! Enviar no WhatsApp",
                        textoConfirmar: "Enviar Login no WhatsApp",
                        textoCancelar: "Fechar",
                        variante: "gold",
                        icone: "bi-stars text-gold",
                        href: respPad.data.whatsapp_padrinho_url,
                    }
                );
            } else {
                await window.confirmarAcao(
                    `Acesso de ${nome} criado com sucesso!\nUsuário: ${respPad.data.usuario} | Senha: ${respPad.data.senha_criada}`,
                    {
                        titulo: "Padrinho Criado!",
                        textoConfirmar: "OK, Entendi",
                        textoCancelar: "",
                        variante: "gold",
                        icone: "bi-stars text-gold",
                    }
                );
            }
        });
    }

    const listaNotificacoesObservacoes = document.getElementById("listaNotificacoesObservacoes");
    if (listaNotificacoesObservacoes) {
        listaNotificacoesObservacoes.addEventListener("click", (event) => {
            const btnEdit = event.target.closest(".btn-edit-convidado");
            if (btnEdit) {
                abrirModalEditarConvidado(btnEdit.dataset.confId, btnEdit.dataset.acompId);
            }
        });
    }

    const listaCardsConfirmacoes = document.getElementById("listaCardsConfirmacoes");
    if (listaCardsConfirmacoes) {
        listaCardsConfirmacoes.addEventListener("click", async (event) => {
            const btnFechar = event.target.closest(".btn-fechar-card-solicitacao");
            if (btnFechar) {
                const { confId, fechado } = btnFechar.dataset;
                const fecharBool = fechado === "1";
                const { ok, data } = await apiJson(`/api/admin/confirmacoes/${confId}/fechar-card`, "POST", { fechado: fecharBool });
                ok
                    ? aplicarResumo(data, fecharBool ? "Card fechado da fila (o convidado continua na lista abaixo)." : "Card reaberto na fila!")
                    : window.showToast(data.erro || "Erro ao atualizar card.", "danger");
                return;
            }

            const btnEdit = event.target.closest(".btn-edit-convidado");
            if (btnEdit) {
                abrirModalEditarConvidado(btnEdit.dataset.confId, btnEdit.dataset.acompId);
                return;
            }

            const btnRemAcomp = event.target.closest(".btn-del-acomp-card");
            if (btnRemAcomp) {
                const { confId, acompId, nome } = btnRemAcomp.dataset;
                const okConfirm = await window.confirmarAcao(
                    `Remover "${nome}" desta solicitação? Somente os nomes que permanecerem serão incluídos na mensagem de confirmação.`,
                    {
                        titulo: "Remover da Solicitação",
                        textoConfirmar: "Sim, Remover",
                        variante: "danger",
                        icone: "bi-person-dash-fill text-danger",
                    }
                );
                if (!okConfirm) return;
                const { ok, data } = await api(`/api/admin/confirmacoes/${confId}/acompanhantes/${acompId}`, { method: "DELETE" });
                ok
                    ? aplicarResumo(data, `"${nome}" foi removido da lista deste convidado.`)
                    : window.showToast(data.erro || "Erro ao remover acompanhante.", "danger");
                return;
            }

            const btnAcao = event.target.closest(".btn-acao-solicitacao");
            if (btnAcao) {
                const { confId, acao, abrirWa, nome } = btnAcao.dataset;
                if (acao === "recusar") {
                    const okRecusar = await window.confirmarAcao(
                        `Recusar o acesso à lista de convidados para "${nome}"?`,
                        {
                            titulo: "Recusar Solicitação",
                            textoConfirmar: "Sim, Recusar",
                            variante: "danger",
                            icone: "bi-x-circle-fill text-danger",
                        }
                    );
                    if (!okRecusar) return;
                }

                btnAcao.disabled = true;
                const { ok, data } = await apiJson(`/api/admin/confirmacoes/${confId}/validar`, "POST", { acao });
                btnAcao.disabled = false;

                if (!ok) {
                    window.showToast(data.erro || "Erro ao atualizar solicitação.", "danger");
                    return;
                }

                aplicarResumo(
                    data,
                    acao === "aprovar"
                        ? "Acesso aprovado! Abrindo WhatsApp do convidado com os nomes liberados..."
                        : acao === "recusar"
                            ? "Solicitação marcada como recusada."
                            : "Solicitação reaberta."
                );

                if (acao === "aprovar" && abrirWa === "1" && data.whatsapp_retorno_url) {
                    const popup = window.open(data.whatsapp_retorno_url, "_blank", "noopener,noreferrer");
                    if (!popup) {
                        await window.confirmarAcao(
                            "Acesso aprovado! Clique abaixo para abrir o WhatsApp do convidado com os nomes liberados.",
                            {
                                titulo: "Enviar Confirmação no WhatsApp",
                                textoConfirmar: "Abrir WhatsApp",
                                textoCancelar: "Fechar",
                                variante: "gold",
                                icone: "bi-whatsapp text-success",
                                href: data.whatsapp_retorno_url,
                            }
                        );
                    }
                } else if (acao === "recusar" && data.whatsapp_retorno_url) {
                    // Passamos href diretamente no botão "Enviar Mensagem" do modal para que o navegador NUNCA bloqueie o WhatsApp!
                    await window.confirmarAcao(
                        "Deseja enviar uma mensagem no WhatsApp informando ao convidado que a lista está encerrada?",
                        {
                            titulo: "Avisar no WhatsApp",
                            textoConfirmar: "Enviar Mensagem",
                            textoCancelar: "Não Enviar",
                            variante: "gold",
                            icone: "bi-whatsapp text-success",
                            href: data.whatsapp_retorno_url,
                        }
                    );
                }
            }
        });
    }

    document.getElementById("tbodyConvidados").addEventListener("click", async (event) => {
        const btnPromoverRapido = event.target.closest(".btn-promover-padrinho-rapido");
        if (btnPromoverRapido) {
            abrirModalEditarConvidado(btnPromoverRapido.dataset.confId, btnPromoverRapido.dataset.acompId, true);
            return;
        }

        const btnEdit = event.target.closest(".btn-edit-convidado");
        if (btnEdit) {
            abrirModalEditarConvidado(btnEdit.dataset.confId, btnEdit.dataset.acompId);
            return;
        }

        const btnValidar = event.target.closest(".btn-validar-conf");
        if (btnValidar) {
            const { confId } = btnValidar.dataset;
            const { ok, data } = await apiJson(`/api/admin/confirmacoes/${confId}/validar`, "POST", {});
            ok
                ? aplicarResumo(data, data.validado ? "Confirmação marcada como conferida!" : "Confirmação marcada como pendente.")
                : window.showToast(data.erro || "Erro ao validar confirmação.", "danger");
            return;
        }

        const btnAcomp = event.target.closest(".btn-del-acomp");
        if (btnAcomp) {
            const { confId, acompId, nome } = btnAcomp.dataset;
            const okConfirm = await window.confirmarAcao(`Remover apenas o(a) acompanhante "${nome}"?`, {
                titulo: "Remover Acompanhante",
                textoConfirmar: "Remover",
                variante: "danger",
                icone: "bi-person-dash-fill text-danger",
            });
            if (!okConfirm) return;
            const { ok, data } = await api(`/api/admin/confirmacoes/${confId}/acompanhantes/${acompId}`, { method: "DELETE" });
            ok ? aplicarResumo(data, "Acompanhante removido.") : window.showToast(data.erro || "Erro ao remover acompanhante.", "danger");
            return;
        }

        const btnConf = event.target.closest(".btn-del-conf");
        if (btnConf) {
            const { confId, nome } = btnConf.dataset;
            const okConfirm = await window.confirmarAcao(
                `Excluir a confirmação inteira de "${nome}" (incluindo acompanhantes vinculados)?`,
                {
                    titulo: "Excluir Confirmação",
                    textoConfirmar: "Sim, Excluir",
                    variante: "danger",
                    icone: "bi-trash-fill text-danger",
                }
            );
            if (!okConfirm) return;
            const { ok, data } = await api(`/api/admin/confirmacoes/${confId}`, { method: "DELETE" });
            ok ? aplicarResumo(data, "Confirmação excluída.") : window.showToast(data.erro || "Erro ao excluir confirmação.", "danger");
        }
    });

    // =========================================================
    // Presentes — imagem (upload, colar, arrastar ou URL)
    // =========================================================
    function definirImagem(url, mensagem = "") {
        inputImagemUrl.value = url || "";
        atualizarPreview();
        statusUpload.textContent = mensagem;
        statusUpload.className = "d-block mb-2 small " + (mensagem ? "text-success" : "text-muted");
    }

    function atualizarPreview() {
        const url = inputImagemUrl.value.trim();
        if (!url) {
            previewImg.classList.add("d-none");
            previewImg.removeAttribute("src");
            textoZona.classList.remove("d-none");
            btnRemoverImagem.classList.add("d-none");
            return;
        }
        delete previewImg.dataset.fallbackAplicado;
        previewImg.src = url;
        previewImg.classList.remove("d-none");
        textoZona.classList.add("d-none");
        btnRemoverImagem.classList.remove("d-none");
    }

    previewImg.addEventListener("error", () => {
        if (!inputImagemUrl.value.trim()) return;
        statusUpload.textContent =
            "Não foi possível carregar essa imagem. Se você colou um link, confira se é o endereço DIRETO da imagem (termina em .jpg, .png, .webp...) ou use o upload.";
        statusUpload.className = "d-block mb-2 small text-danger";
    });

    previewImg.addEventListener("load", () => {
        if (statusUpload.classList.contains("text-danger")) {
            statusUpload.textContent = "";
            statusUpload.className = "d-block mb-2 small text-muted";
        }
    });

    let timerPreview = null;
    inputImagemUrl.addEventListener("input", () => {
        clearTimeout(timerPreview);
        timerPreview = setTimeout(atualizarPreview, 400);
    });

    btnRemoverImagem.addEventListener("click", () => {
        inputArquivo.value = "";
        definirImagem("");
    });

    function carregarElementoImagem(file) {
        return new Promise((resolve, reject) => {
            const url = URL.createObjectURL(file);
            const img = new Image();
            img.onload = () => {
                URL.revokeObjectURL(url);
                resolve(img);
            };
            img.onerror = () => {
                URL.revokeObjectURL(url);
                reject(new Error("Não foi possível ler esta imagem. Tente outro arquivo (JPG ou PNG)."));
            };
            img.src = url;
        });
    }

    /** Reduz fotos grandes (ex.: celular) para no máx. 1600px antes de enviar. GIF é mantido (animação). */
    async function prepararImagem(file) {
        const tipo = (file.type || "").toLowerCase();
        if (tipo.includes("heic") || tipo.includes("heif") || /\.hei[cf]$/i.test(file.name || "")) {
            throw new Error("Fotos HEIC (iPhone) não abrem nos navegadores. Converta para JPG ou tire um print da foto.");
        }
        if (tipo && !TIPOS_IMAGEM.includes(tipo)) {
            throw new Error("Formato não suportado. Use PNG, JPG, WEBP ou GIF.");
        }
        if (tipo === "image/gif") return file;

        const img = await carregarElementoImagem(file);
        const maiorLado = Math.max(img.naturalWidth, img.naturalHeight);
        if (maiorLado <= MAX_LADO_IMAGEM && file.size <= 1.5 * 1024 * 1024) return file;

        const escala = Math.min(1, MAX_LADO_IMAGEM / maiorLado);
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.naturalWidth * escala);
        canvas.height = Math.round(img.naturalHeight * escala);
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff"; // evita fundo preto em PNG transparente
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
        if (!blob) return file;
        return new File([blob], "foto.jpg", { type: "image/jpeg" });
    }

    async function enviarArquivo(file) {
        if (!file || uploadEmAndamento) return;
        uploadEmAndamento = true;
        btnSalvarPresente.disabled = true;
        statusUpload.className = "d-block mb-2 small text-muted";
        statusUpload.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span>Preparando e enviando a foto...';

        try {
            const preparado = await prepararImagem(file);
            const formData = new FormData();
            formData.append("imagem", preparado, preparado.name || "foto");

            const { ok, data } = await api("/api/admin/upload-imagem", { method: "POST", body: formData });
            if (!ok) throw new Error(data.erro || "Falha ao enviar a foto.");

            definirImagem(data.url, "Foto enviada com sucesso! Clique em \"Salvar Presente\" para gravar.");
        } catch (err) {
            statusUpload.textContent = err.message;
            statusUpload.className = "d-block mb-2 small text-danger";
        } finally {
            uploadEmAndamento = false;
            btnSalvarPresente.disabled = false;
            inputArquivo.value = "";
        }
    }

    zonaUpload.addEventListener("click", () => inputArquivo.click());
    zonaUpload.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            inputArquivo.click();
        }
    });
    inputArquivo.addEventListener("change", () => enviarArquivo(inputArquivo.files[0]));

    ["dragenter", "dragover"].forEach((ev) =>
        zonaUpload.addEventListener(ev, (e) => {
            e.preventDefault();
            zonaUpload.classList.add("dragover");
        })
    );
    ["dragleave", "drop"].forEach((ev) =>
        zonaUpload.addEventListener(ev, (e) => {
            e.preventDefault();
            zonaUpload.classList.remove("dragover");
        })
    );
    zonaUpload.addEventListener("drop", (e) => {
        const file = e.dataTransfer && e.dataTransfer.files[0];
        if (file) enviarArquivo(file);
    });

    // Ctrl + V com uma imagem copiada (print, foto do site etc.)
    document.addEventListener("paste", (e) => {
        if (!modalPresenteEl.classList.contains("show")) return;
        const itens = (e.clipboardData && e.clipboardData.items) || [];
        for (const item of itens) {
            if (item.kind === "file" && item.type.startsWith("image/")) {
                e.preventDefault();
                enviarArquivo(item.getAsFile());
                return;
            }
        }
    });

    // Botão para testar o link da loja
    function atualizarBotaoLink() {
        const link = inputLink.value.trim();
        const valido = /^https?:\/\/[^\s]+\.[^\s]+/i.test(link);
        btnTestarLink.classList.toggle("disabled", !valido);
        btnTestarLink.href = valido ? link : "#";
    }
    inputLink.addEventListener("input", atualizarBotaoLink);

    // =========================================================
    // Presentes — CRUD
    // =========================================================
    function abrirModalPresente(item = null) {
        formPresente.reset();
        erroPresente.classList.add("d-none");
        document.getElementById("presenteId").value = item ? item.id : "";
        document.getElementById("modalCrudPresenteLabel").textContent = item ? "Editar Presente" : "Adicionar Novo Presente";
        if (item) {
            document.getElementById("presenteNome").value = item.nome || "";
            document.getElementById("presenteDescricao").value = item.descricao || "";
            document.getElementById("presenteValor").value = item.valor ?? "";
            inputLink.value = item.link_externo || "";
        }
        definirImagem(item ? item.imagem_url : "");
        atualizarBotaoLink();
        modalPresente.show();
    }

    document.getElementById("btnNovoPresente").addEventListener("click", () => abrirModalPresente());

    const btnCarregarDivertidos = document.getElementById("btnCarregarDivertidos");
    if (btnCarregarDivertidos) {
        btnCarregarDivertidos.addEventListener("click", async (e) => {
            const btn = e.currentTarget;
            btn.disabled = true;
            const { ok, data } = await apiJson("/api/admin/presentes/divertidos", "POST", {});
            btn.disabled = false;
            if (!ok) return window.showToast(data.erro || "Erro ao carregar presentes divertidos.", "danger");
            aplicarResumo(data, data.adicionados ? `${data.adicionados} presente(s) divertido(s) adicionado(s)!` : "Os presentes divertidos já estavam na lista.");
        });
    }

    document.getElementById("tbodyPresentes").addEventListener("click", async (event) => {
        const btnEditar = event.target.closest(".btn-editar-presente");
        if (btnEditar) {
            // IDs vêm do banco como número; dataset é sempre string
            const item = estado.presentes.find((p) => String(p.id) === btnEditar.dataset.id);
            if (item) abrirModalPresente(item);
            return;
        }

        const btnExcluir = event.target.closest(".btn-excluir-presente");
        if (btnExcluir) {
            const { id, nome } = btnExcluir.dataset;
            const okConfirm = await window.confirmarAcao(`Deseja excluir o presente "${nome}"?`, {
                titulo: "Excluir Presente",
                textoConfirmar: "Excluir",
                variante: "danger",
                icone: "bi-trash-fill text-danger",
            });
            if (!okConfirm) return;
            const { ok, data } = await api(`/api/admin/presentes/${id}`, { method: "DELETE" });
            ok ? aplicarResumo(data, "Presente excluído.") : window.showToast(data.erro || "Erro ao excluir presente.", "danger");
            return;
        }

        const btnLiberar = event.target.closest(".btn-liberar-presente");
        if (btnLiberar) {
            const okConfirm = await window.confirmarAcao("Liberar este presente para ficar disponível novamente?", {
                titulo: "Liberar Reserva",
                textoConfirmar: "Liberar Presente",
                variante: "gold",
                icone: "bi-arrow-counterclockwise text-gold",
            });
            if (!okConfirm) return;
            const { ok, data } = await api(`/api/admin/presentes/${btnLiberar.dataset.id}/liberar`, { method: "POST" });
            ok ? aplicarResumo(data, "Reserva liberada! Presente disponível novamente.") : window.showToast(data.erro || "Erro ao liberar presente.", "danger");
        }
    });

    formPresente.addEventListener("submit", async (event) => {
        event.preventDefault();
        erroPresente.classList.add("d-none");
        if (uploadEmAndamento) return mostrarErro(erroPresente, "Aguarde o envio da foto terminar.");

        const id = document.getElementById("presenteId").value.trim();
        const valorBruto = document.getElementById("presenteValor").value.replace(",", ".");
        const payload = {
            nome: document.getElementById("presenteNome").value.trim(),
            descricao: document.getElementById("presenteDescricao").value.trim(),
            valor: valorBruto === "" ? NaN : Number(valorBruto),
            imagem_url: inputImagemUrl.value.trim(),
            link_externo: inputLink.value.trim(),
        };

        if (payload.nome.length < 2) return mostrarErro(erroPresente, "Informe o nome do presente.");
        if (Number.isNaN(payload.valor) || payload.valor < 0) return mostrarErro(erroPresente, "Informe um valor numérico válido (ex.: 150 ou 150.90).");
        if (payload.link_externo && !/^https?:\/\//i.test(payload.link_externo) && !/^[\w.-]+\.[a-z]{2,}/i.test(payload.link_externo)) {
            return mostrarErro(erroPresente, "O link da loja deve começar com https://");
        }

        btnSalvarPresente.disabled = true;
        const { ok, data } = await apiJson(id ? `/api/admin/presentes/${id}` : "/api/admin/presentes", id ? "PUT" : "POST", payload);
        btnSalvarPresente.disabled = false;

        if (!ok) return mostrarErro(erroPresente, data.erro || "Erro ao salvar presente.");
        modalPresente.hide();
        aplicarResumo(data, id ? "Presente atualizado!" : "Presente adicionado!");
    });

    // =========================================================
    // Padrinhos — CRUD com validação e seleção direta da lista de convidados
    // =========================================================
    const selectConvidadoParaPadrinho = document.getElementById("selectConvidadoParaPadrinho");
    const wrapSelectConvidadoPadrinho = document.getElementById("wrapSelectConvidadoPadrinho");
    const padrinhoTelefoneConvidado = document.getElementById("padrinhoTelefoneConvidado");

    function gerarSenhaAleatoriaPadrinho() {
        const alfabeto = "abcdefghjkmnpqrstuvwxyz23456789";
        const valores = crypto.getRandomValues(new Uint32Array(8));
        return Array.from(valores, (v) => alfabeto[v % alfabeto.length]).join("");
    }

    function popularSelectConvidadosPadrinho() {
        if (!selectConvidadoParaPadrinho) return;
        const pessoas = estado.pessoas || [];
        const opcoes = ['<option value="">-- Escolha um convidado da lista (ou digite abaixo) --</option>'];
        pessoas.forEach((p, idx) => {
            const num = p.numero_convidado ? `#${p.numero_convidado} ` : "";
            const vinculo = p.tipo === "Titular" ? "Titular" : `${p.parentesco} de ${p.vinculado_a}`;
            const tel = p.telefone && p.telefone !== "Cadastro Manual" ? p.telefone : "";
            opcoes.push(
                `<option value="${idx}" data-nome="${escaparHtml(p.nome)}" data-telefone="${escaparHtml(tel)}">${num}${escaparHtml(p.nome)} (${escaparHtml(vinculo)}${tel ? " - " + escaparHtml(tel) : ""})</option>`
            );
        });
        selectConvidadoParaPadrinho.innerHTML = opcoes.join("");
    }

    if (selectConvidadoParaPadrinho) {
        selectConvidadoParaPadrinho.addEventListener("change", () => {
            const opt = selectConvidadoParaPadrinho.options[selectConvidadoParaPadrinho.selectedIndex];
            if (!opt || !opt.value) return;
            const nomeSel = opt.dataset.nome || "";
            const telSel = opt.dataset.telefone || "";
            document.getElementById("padrinhoNome").value = nomeSel;
            document.getElementById("padrinhoUsuario").value = sugerirUsuario(nomeSel);
            if (padrinhoTelefoneConvidado) padrinhoTelefoneConvidado.value = telSel;
            if (!inputSenhaPadrinho.value.trim()) {
                inputSenhaPadrinho.value = gerarSenhaAleatoriaPadrinho();
                inputSenhaPadrinho.type = "text";
            }
        });
    }

    function abrirModalPadrinho(p = null) {
        formPadrinho.reset();
        erroPadrinho.classList.add("d-none");
        formPadrinho.querySelectorAll(".is-invalid").forEach((el) => el.classList.remove("is-invalid"));
        inputSenhaPadrinho.type = "password";
        if (padrinhoTelefoneConvidado) padrinhoTelefoneConvidado.value = "";

        if (wrapSelectConvidadoPadrinho) {
            wrapSelectConvidadoPadrinho.classList.toggle("d-none", !!p);
            if (!p) popularSelectConvidadosPadrinho();
        }

        document.getElementById("padrinhoId").value = p ? p.id : "";
        document.getElementById("modalCrudPadrinhoLabel").textContent = p ? "Editar Padrinho / Madrinha" : "Novo Padrinho / Madrinha";
        document.getElementById("hintSenhaPadrinho").classList.toggle("d-none", !!p);
        document.getElementById("textoAjudaSenha").textContent = p
            ? "Deixe em branco para manter a senha atual."
            : "Mínimo 6 caracteres, diferente do usuário.";
        inputSenhaPadrinho.placeholder = p ? "Manter senha atual" : "Mínimo 6 caracteres";

        if (p) {
            document.getElementById("padrinhoNome").value = p.nome || "";
            document.getElementById("padrinhoPapel").value = p.papel === "Casal" ? "Casal de Padrinhos" : p.papel || "Padrinho";
            document.getElementById("padrinhoPar").value = p.par_nome || "";
            document.getElementById("padrinhoUsuario").value = p.usuario || "";
            document.getElementById("padrinhoObservacao").value = p.observacao || "";
            if (padrinhoTelefoneConvidado) {
                let telPad = p.telefone || "";
                if (!telPad) {
                    const matchPessoa = (estado.pessoas || []).find(
                        (x) => (x.nome || "").toLowerCase() === (p.nome || "").toLowerCase() && x.telefone && x.telefone !== "Cadastro Manual"
                    );
                    if (matchPessoa) telPad = matchPessoa.telefone;
                }
                padrinhoTelefoneConvidado.value = telPad;
            }
        }
        modalPadrinho.show();
    }

    function sugerirUsuario(nome) {
        return nome
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .toLowerCase()
            .replace(/&/g, " e ")
            .replace(/[^a-z0-9]+/g, ".")
            .replace(/^\.+|\.+$/g, "")
            .slice(0, 30);
    }

    document.getElementById("padrinhoNome").addEventListener("blur", (e) => {
        const usuario = document.getElementById("padrinhoUsuario");
        if (!usuario.value.trim() && e.target.value.trim()) usuario.value = sugerirUsuario(e.target.value);
    });

    document.getElementById("padrinhoUsuario").addEventListener("input", (e) => {
        const pos = e.target.selectionStart;
        e.target.value = e.target.value.toLowerCase().replace(/\s/g, "");
        e.target.setSelectionRange(pos, pos);
    });

    document.getElementById("btnMostrarSenhaPadrinho").addEventListener("click", () => {
        inputSenhaPadrinho.type = inputSenhaPadrinho.type === "password" ? "text" : "password";
    });

    document.getElementById("btnGerarSenhaPadrinho").addEventListener("click", () => {
        const alfabeto = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
        const valores = crypto.getRandomValues(new Uint32Array(10));
        inputSenhaPadrinho.value = Array.from(valores, (v) => alfabeto[v % alfabeto.length]).join("");
        inputSenhaPadrinho.type = "text";
        window.showToast("Senha gerada! Anote e envie ao padrinho antes de salvar.", "dark");
    });

    document.getElementById("btnNovoPadrinho").addEventListener("click", () => abrirModalPadrinho());

    document.getElementById("tbodyPadrinhos").addEventListener("click", async (event) => {
        const btnEditar = event.target.closest(".btn-editar-padrinho");
        if (btnEditar) {
            const p = (estado.padrinhos || []).find((x) => String(x.id) === btnEditar.dataset.id);
            if (p) abrirModalPadrinho(p);
            return;
        }

        const btnExcluir = event.target.closest(".btn-excluir-padrinho");
        if (btnExcluir) {
            const { id, nome } = btnExcluir.dataset;
            const okConfirm = await window.confirmarAcao(
                `Excluir o acesso de "${nome}"? Os recados dele no mural também serão removidos.`,
                {
                    titulo: "Excluir Padrinho / Madrinha",
                    textoConfirmar: "Sim, Excluir",
                    variante: "danger",
                    icone: "bi-person-x-fill text-danger",
                }
            );
            if (!okConfirm) return;
            const { ok, data } = await api(`/api/admin/padrinhos/${id}`, { method: "DELETE" });
            ok ? aplicarResumo(data, "Padrinho excluído.") : window.showToast(data.erro || "Erro ao excluir padrinho.", "danger");
        }
    });

    formPadrinho.addEventListener("submit", async (event) => {
        event.preventDefault();
        erroPadrinho.classList.add("d-none");
        formPadrinho.querySelectorAll(".is-invalid").forEach((el) => el.classList.remove("is-invalid"));

        const id = document.getElementById("padrinhoId").value.trim();
        const campos = {
            nome: document.getElementById("padrinhoNome"),
            usuario: document.getElementById("padrinhoUsuario"),
            senha: inputSenhaPadrinho,
        };
        const payload = {
            nome: campos.nome.value.trim(),
            papel: document.getElementById("padrinhoPapel").value,
            par_nome: document.getElementById("padrinhoPar").value.trim(),
            usuario: campos.usuario.value.trim().toLowerCase(),
            senha: campos.senha.value,
            observacao: document.getElementById("padrinhoObservacao").value.trim(),
            telefone: padrinhoTelefoneConvidado ? padrinhoTelefoneConvidado.value.trim() : "",
        };

        const falhar = (campo, msg) => {
            campo.classList.add("is-invalid");
            campo.focus();
            mostrarErro(erroPadrinho, msg);
        };

        if (payload.nome.length < 2) return falhar(campos.nome, "Informe o nome do padrinho/madrinha.");
        if (!RE_USUARIO.test(payload.usuario)) {
            return falhar(campos.usuario, "Usuário inválido: 3 a 30 caracteres, apenas letras minúsculas, números, ponto, hífen ou _ (sem espaços/acentos).");
        }
        const duplicado = (estado.padrinhos || []).some((p) => p.usuario.toLowerCase() === payload.usuario && String(p.id) !== id);
        if (duplicado) return falhar(campos.usuario, `O usuário "${payload.usuario}" já está em uso por outro padrinho.`);

        if (!id || payload.senha) {
            if (payload.senha.length < 6) return falhar(campos.senha, "A senha deve ter pelo menos 6 caracteres.");
            if (payload.senha.trim() !== payload.senha) return falhar(campos.senha, "A senha não pode começar nem terminar com espaço.");
            if (payload.senha.toLowerCase() === payload.usuario) return falhar(campos.senha, "A senha não pode ser igual ao usuário.");
        }

        const btn = document.getElementById("btnSalvarPadrinho");
        btn.disabled = true;
        const { ok, data } = await apiJson(id ? `/api/admin/padrinhos/${id}` : "/api/admin/padrinhos", id ? "PUT" : "POST", payload);
        btn.disabled = false;

        if (!ok) return mostrarErro(erroPadrinho, data.erro || "Erro ao salvar padrinho.");
        modalPadrinho.hide();
        aplicarResumo(data, id ? "Padrinho atualizado!" : `Acesso criado! Login: ${payload.usuario}`);

        if (!id && data.whatsapp_padrinho_url) {
            await window.confirmarAcao(
                `Acesso de ${payload.nome} criado com sucesso!\nUsuário: ${data.usuario} | Senha: ${data.senha_criada}\n\nClique abaixo para enviar o convite oficial com Login e Senha no WhatsApp da pessoa.`,
                {
                    titulo: "Padrinho Criado! Enviar no WhatsApp",
                    textoConfirmar: "Enviar Login no WhatsApp",
                    textoCancelar: "Fechar",
                    variante: "gold",
                    icone: "bi-stars text-gold",
                    href: data.whatsapp_padrinho_url,
                }
            );
        } else if (id && data.credenciais_alteradas && data.whatsapp_padrinho_url) {
            const detSenha = data.senha_criada ? ` | Nova Senha: ${data.senha_criada}` : " (senha anterior mantida)";
            await window.confirmarAcao(
                `O acesso de ${payload.nome} foi atualizado!\nNovo Usuário: ${data.usuario}${detSenha}\n\nClique abaixo para enviar o novo Login/Senha no WhatsApp da pessoa.`,
                {
                    titulo: "Login / Senha Atualizados!",
                    textoConfirmar: "Enviar Novo Login no WhatsApp",
                    textoCancelar: "Fechar",
                    variante: "gold",
                    icone: "bi-whatsapp text-success",
                    href: data.whatsapp_padrinho_url,
                }
            );
        }
    });

    const btnAddPresentesCasa = document.getElementById("btnAddPresentesCasa");

if (btnAddPresentesCasa) {
    btnAddPresentesCasa.addEventListener("click", async () => {
        const okConfirm = await window.confirmarAcao(
            "Deseja adicionar os presentes de casa (base Havan) que ainda não estão cadastrados?",
            {
                titulo: "Adicionar Presentes de Casa",
                textoConfirmar: "Adicionar Lista",
                variante: "gold",
                icone: "bi-house-heart-fill text-gold",
            }
        );
        if (!okConfirm) {
            return;
        }

        const textoOriginal = btnAddPresentesCasa.innerHTML;
        btnAddPresentesCasa.disabled = true;
        btnAddPresentesCasa.innerHTML =
            '<span class="spinner-border spinner-border-sm me-1" aria-hidden="true"></span>Adicionando...';

        try {
            const resp = await fetch("/api/admin/presentes/casa", {
                method: "POST",
                headers: { "Content-Type": "application/json" }
            });
            const data = await resp.json();

            if (!resp.ok || !data.ok) {
                throw new Error(data.erro || "Não foi possível adicionar os presentes de casa.");
            }

            const msg = data.adicionados > 0
                ? `${data.adicionados} presentes de casa adicionados com sucesso!`
                : "Todos os presentes dessa lista já estavam cadastrados.";

            window.showToast(msg, "success");
            await carregarDados(false);
        } catch (err) {
            window.showToast(err.message || "Erro ao conectar com o servidor.", "danger");
        } finally {
            btnAddPresentesCasa.disabled = false;
            btnAddPresentesCasa.innerHTML = textoOriginal;
        }
    });
}

    // =========================================================
    // Convidado Manual, Fotos & Nossa História, Recados e Configurações
    // =========================================================
    const modalConvidadoManualEl = document.getElementById("modalConvidadoManual");
    const modalConvidadoManual = modalConvidadoManualEl ? new bootstrap.Modal(modalConvidadoManualEl) : null;
    const formConvidadoManual = document.getElementById("formConvidadoManual");
    const listaAcompManual = document.getElementById("listaAcompManual");
    const erroConvidadoManual = document.getElementById("erroConvidadoManual");

    function adicionarLinhaAcompManual() {
        const div = document.createElement("div");
        div.className = "row g-2 align-items-center acomp-manual-row p-2 rounded border bg-light";
        div.innerHTML = `
            <div class="col-md-4">
                <input type="text" class="form-control form-control-sm wedding-input manual-acomp-nome" placeholder="Nome completo *" required>
            </div>
            <div class="col-md-3">
                <select class="form-select form-select-sm wedding-input manual-acomp-parentesco">
                    <option value="Cônjuge/Parceiro(a)">Cônjuge/Parceiro(a)</option>
                    <option value="Filho(a)">Filho(a)</option>
                    <option value="Pai">Pai</option>
                    <option value="Mãe">Mãe</option>
                    <option value="Irmão">Irmão</option>
                    <option value="Irmã">Irmã</option>
                    <option value="Outro">Outro (Primo, Tio...)</option>
                </select>
            </div>
            <div class="col-md-2">
                <select class="form-select form-select-sm wedding-input manual-acomp-faixa">
                    <option value="Adulto">Adulto</option>
                    <option value="Criança">Criança</option>
                </select>
            </div>
            <div class="col-md-2">
                <input type="number" min="0" max="17" class="form-control form-control-sm wedding-input manual-acomp-idade d-none" placeholder="Idade">
            </div>
            <div class="col-md-1 text-end">
                <button type="button" class="btn btn-sm btn-outline-danger btn-rem-acomp-manual"><i class="bi bi-x-lg"></i></button>
            </div>
            <div class="col-12 d-none wrap-manual-parentesco-outro">
                <input type="text" class="form-control form-control-sm wedding-input manual-acomp-parentesco-outro" maxlength="60" placeholder="Especifique o vínculo (Ex: Primo, Tia, Amigo)...">
            </div>
        `;
        const selPar = div.querySelector(".manual-acomp-parentesco");
        const wrapOutro = div.querySelector(".wrap-manual-parentesco-outro");
        const inpOutro = div.querySelector(".manual-acomp-parentesco-outro");
        selPar.addEventListener("change", () => {
            const ehOutro = selPar.value === "Outro";
            wrapOutro.classList.toggle("d-none", !ehOutro);
            if (!ehOutro) inpOutro.value = "";
        });

        const selFaixa = div.querySelector(".manual-acomp-faixa");
        const inpIdade = div.querySelector(".manual-acomp-idade");
        selFaixa.addEventListener("change", () => {
            const crianca = selFaixa.value === "Criança";
            inpIdade.classList.toggle("d-none", !crianca);
            if (!crianca) inpIdade.value = "";
        });
        div.querySelector(".btn-rem-acomp-manual").addEventListener("click", () => div.remove());
        listaAcompManual.appendChild(div);
    }

    const btnNovoConvidadoManual = document.getElementById("btnNovoConvidadoManual");
    if (btnNovoConvidadoManual && modalConvidadoManual) {
        btnNovoConvidadoManual.addEventListener("click", () => {
            formConvidadoManual.reset();
            listaAcompManual.innerHTML = "";
            erroConvidadoManual.classList.add("d-none");
            modalConvidadoManual.show();
        });
        document.getElementById("btnAddAcompManual").addEventListener("click", adicionarLinhaAcompManual);

        formConvidadoManual.addEventListener("submit", async (e) => {
            e.preventDefault();
            erroConvidadoManual.classList.add("d-none");
            const acompanhantes = [];
            for (const row of listaAcompManual.querySelectorAll(".acomp-manual-row")) {
                const nomeA = row.querySelector(".manual-acomp-nome").value.trim();
                const parSel = row.querySelector(".manual-acomp-parentesco").value;
                const parOutro = (row.querySelector(".manual-acomp-parentesco-outro")?.value || "").trim();
                const faixaA = row.querySelector(".manual-acomp-faixa").value;
                const idadeRaw = row.querySelector(".manual-acomp-idade").value.trim();
                if (!nomeA) continue;
                acompanhantes.push({
                    nome: nomeA,
                    parentesco: parSel === "Outro" ? (parOutro || "Outro") : parSel,
                    parentesco_outro: parOutro,
                    faixa_etaria: faixaA,
                    idade: faixaA === "Criança" && idadeRaw !== "" ? Number(idadeRaw) : null,
                });
            }

            const payload = {
                nome: document.getElementById("manualNome").value.trim(),
                telefone: document.getElementById("manualTelefone").value.trim(),
                email: document.getElementById("manualEmail").value.trim(),
                observacoes: document.getElementById("manualObs").value.trim(),
                acompanhantes,
                validado: true,
            };

            const btn = document.getElementById("btnSalvarConvidadoManual");
            btn.disabled = true;
            const { ok, data } = await apiJson("/api/admin/confirmacoes", "POST", payload);
            btn.disabled = false;
            if (!ok) return mostrarErro(erroConvidadoManual, data.erro || "Erro ao adicionar convidado.");
            modalConvidadoManual.hide();
            aplicarResumo(data, "Convidado adicionado com sucesso!");
        });
    }

    // Switch liberar/bloquear fotos do dia do casamento
    const switchFotosCasamento = document.getElementById("switchFotosCasamento");
    if (switchFotosCasamento) {
        switchFotosCasamento.addEventListener("change", async () => {
            const liberado = switchFotosCasamento.checked;
            const { ok, data } = await apiJson("/api/admin/configuracoes", "PUT", { fotos_casamento_liberadas: liberado });
            if (!ok) {
                switchFotosCasamento.checked = !liberado;
                return window.showToast(data.erro || "Erro ao alterar configuração.", "danger");
            }
            aplicarResumo(data, liberado ? "Postagem de fotos do casamento LIBERADA!" : "Postagem de fotos do casamento BLOQUEADA.");
        });
    }

    // Salvar Nossa História
    const formHistoria = document.getElementById("formHistoriaCasal");
    if (formHistoria) {
        formHistoria.addEventListener("submit", async (e) => {
            e.preventDefault();
            const btn = document.getElementById("btnSalvarHistoria");
            btn.disabled = true;
            const { ok, data } = await apiJson("/api/admin/configuracoes", "PUT", {
                historia_titulo: document.getElementById("historiaTitulo").value.trim(),
                historia_subtitulo: document.getElementById("historiaSubtitulo").value.trim(),
                historia_texto: document.getElementById("historiaTexto").value.trim(),
            });
            btn.disabled = false;
            ok ? aplicarResumo(data, "Texto da Nossa História atualizado!") : window.showToast(data.erro || "Erro ao salvar história.", "danger");
        });
    }

    // Filtro e CRUD de Fotos
    document.querySelectorAll(".filtro-adm-foto").forEach((btn) => {
        btn.addEventListener("click", () => {
            document.querySelectorAll(".filtro-adm-foto").forEach((b) => {
                b.classList.remove("active", "btn-gold");
                b.classList.add("btn-outline-gold");
            });
            btn.classList.add("active", "btn-gold");
            btn.classList.remove("btn-outline-gold");
            filtroCategoriaFoto = btn.dataset.cat;
            renderizarFotos();
        });
    });

    const modalFotoEl = document.getElementById("modalCrudFoto");
    const modalFoto = modalFotoEl ? new bootstrap.Modal(modalFotoEl) : null;
    const formCrudFoto = document.getElementById("formCrudFoto");
    const fotoArquivo = document.getElementById("fotoArquivo");
    const fotoImagemUrl = document.getElementById("fotoImagemUrl");
    const statusUploadFoto = document.getElementById("statusUploadFoto");
    const erroCrudFoto = document.getElementById("erroCrudFoto");

    const btnNovaFoto = document.getElementById("btnNovaFoto");
    if (btnNovaFoto && modalFoto) {
        btnNovaFoto.addEventListener("click", () => {
            formCrudFoto.reset();
            statusUploadFoto.textContent = "";
            erroCrudFoto.classList.add("d-none");
            modalFoto.show();
        });

        fotoArquivo.addEventListener("change", async () => {
            const file = fotoArquivo.files[0];
            if (!file) return;
            statusUploadFoto.textContent = "Enviando foto...";
            statusUploadFoto.className = "text-muted d-block mt-1 small";
            try {
                const preparado = await prepararImagem(file);
                const fd = new FormData();
                fd.append("imagem", preparado, preparado.name || "foto.jpg");
                const { ok, data } = await api("/api/admin/fotos/upload", { method: "POST", body: fd });
                if (!ok) throw new Error(data.erro || "Falha no upload.");
                fotoImagemUrl.value = data.url;
                statusUploadFoto.textContent = "Foto enviada! Clique em Salvar Foto.";
                statusUploadFoto.className = "text-success d-block mt-1 small";
            } catch (err) {
                statusUploadFoto.textContent = err.message;
                statusUploadFoto.className = "text-danger d-block mt-1 small";
            }
        });

        formCrudFoto.addEventListener("submit", async (e) => {
            e.preventDefault();
            erroCrudFoto.classList.add("d-none");
            const url = fotoImagemUrl.value.trim();
            if (!url) return mostrarErro(erroCrudFoto, "Selecione um arquivo de foto ou cole o endereço da imagem.");
            const btn = document.getElementById("btnSalvarFoto");
            btn.disabled = true;
            const { ok, data } = await apiJson("/api/admin/fotos", "POST", {
                categoria: document.getElementById("fotoCategoria").value,
                imagem_url: url,
                legenda: document.getElementById("fotoLegenda").value.trim(),
            });
            btn.disabled = false;
            if (!ok) return mostrarErro(erroCrudFoto, data.erro || "Erro ao salvar foto.");
            modalFoto.hide();
            aplicarResumo(data, "Foto adicionada à galeria!");
        });
    }

    const gridAdminFotos = document.getElementById("gridAdminFotos");
    if (gridAdminFotos) {
        gridAdminFotos.addEventListener("click", async (e) => {
            const btn = e.target.closest(".btn-excluir-foto");
            if (!btn) return;
            const okConfirm = await window.confirmarAcao("Deseja excluir esta foto da galeria?", {
                titulo: "Excluir Foto",
                textoConfirmar: "Excluir",
                variante: "danger",
                icone: "bi-trash-fill text-danger",
            });
            if (!okConfirm) return;
            const { ok, data } = await api(`/api/admin/fotos/${btn.dataset.id}`, { method: "DELETE" });
            ok ? aplicarResumo(data, "Foto excluída.") : window.showToast(data.erro || "Erro ao excluir foto.", "danger");
        });
    }

    // Recados (apenas Arquivar, Voltar ao Mural ou Excluir — sem edição)
    const tbodyRecados = document.getElementById("tbodyRecados");
    if (tbodyRecados) {
        tbodyRecados.addEventListener("click", async (e) => {
            const btnStatus = e.target.closest(".btn-status-recado");
            if (btnStatus) {
                const { id, status } = btnStatus.dataset;
                const { ok, data } = await apiJson(`/api/admin/recados/${id}/status`, "POST", { status });
                ok
                    ? aplicarResumo(data, status === "arquivado" ? "Recado arquivado." : "Recado restaurado ao mural!")
                    : window.showToast(data.erro || "Erro ao atualizar recado.", "danger");
                return;
            }
            const btnDel = e.target.closest(".btn-excluir-recado");
            if (btnDel) {
                const okConfirm = await window.confirmarAcao(
                    `Excluir permanentemente o recado de "${btnDel.dataset.nome}"?`,
                    {
                        titulo: "Excluir Recado",
                        textoConfirmar: "Sim, Excluir",
                        variante: "danger",
                        icone: "bi-trash-fill text-danger",
                    }
                );
                if (!okConfirm) return;
                const { ok, data } = await api(`/api/admin/recados/${btnDel.dataset.id}`, { method: "DELETE" });
                ok ? aplicarResumo(data, "Recado excluído.") : window.showToast(data.erro || "Erro ao excluir recado.", "danger");
            }
        });
    }

    // Configurações de WhatsApp e Localização
    const cfgWhatsappInput = document.getElementById("cfgWhatsapp");
    if (cfgWhatsappInput) {
        cfgWhatsappInput.addEventListener("input", () => {
            let dig = cfgWhatsappInput.value.replace(/\D/g, "");
            if (dig.startsWith("55") && (dig.length === 12 || dig.length === 13)) {
                dig = dig.slice(2);
            }
            const wa = dig.length >= 10 ? `55${dig.slice(0, 11)}` : dig;
            const prev = document.getElementById("previewWaMeLink");
            if (prev) prev.textContent = `https://wa.me/${wa}`;
        });
    }

    const formConfig = document.getElementById("formConfigCasamento");
    if (formConfig) {
        formConfig.addEventListener("submit", async (e) => {
            e.preventDefault();
            const erroCfg = document.getElementById("erroConfigCasamento");
            erroCfg.classList.add("d-none");
            const btn = document.getElementById("btnSalvarConfig");
            btn.disabled = true;

            const payload = {
                whatsapp_noivos: document.getElementById("cfgWhatsapp").value.trim(),
                chave_pix: document.getElementById("cfgChavePix").value.trim(),
                local: document.getElementById("cfgLocalNome").value.trim(),
                endereco: document.getElementById("cfgEndereco").value.trim(),
                referencia: document.getElementById("cfgReferencia").value.trim(),
                maps_url: document.getElementById("cfgMapsUrl").value.trim(),
                waze_url: document.getElementById("cfgWazeUrl").value.trim(),
                maps_embed_url: document.getElementById("cfgMapsEmbed").value.trim(),
            };

            const { ok, data } = await apiJson("/api/admin/configuracoes", "PUT", payload);
            btn.disabled = false;
            if (!ok) return mostrarErro(erroCfg, data.erro || "Erro ao salvar configurações.");
            aplicarResumo(data, "Configurações de WhatsApp e Localização salvas!");
        });
    }

    // Renderização inicial
    carregarDados(false);
});
