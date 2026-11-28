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

        const alerta = document.getElementById("alertaDuplicados");
        if (alerta) {
            const qtd = stats.confirmacoes_duplicadas || 0;
            document.getElementById("qtdDuplicados").textContent = qtd;
            alerta.classList.toggle("d-none", qtd === 0);
        }
    }

    function renderizarConvidados() {
        const tbody = document.getElementById("tbodyConvidados");
        const termo = (inputBusca.value || "").trim().toLowerCase();

        const filtrados = estado.pessoas.filter((p) => {
            if (!termo) return true;
            const texto = `${p.nome} ${p.tipo} ${p.parentesco} ${p.vinculado_a} ${p.faixa_etaria} ${p.telefone} ${p.email || ""} ${p.observacoes}`.toLowerCase();
            return texto.includes(termo);
        });

        if (filtrados.length === 0) {
            tbody.innerHTML = `<tr><td colspan="8" class="text-center py-4 text-muted">Nenhum convidado encontrado.</td></tr>`;
            return;
        }

        tbody.innerHTML = filtrados
            .map((p) => {
                let badgeTipo =
                    p.tipo === "Titular"
                        ? '<span class="badge bg-dark">Titular</span>'
                        : '<span class="badge bg-light text-dark border">Acompanhante</span>';
                if (p.tipo === "Titular" && p.duplicado) {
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

                const btnExcluir = p.acompanhante_id
                    ? `<button type="button" class="btn btn-sm btn-outline-danger btn-del-acomp"
                               data-conf-id="${escaparHtml(p.registro_id)}" data-acomp-id="${escaparHtml(p.acompanhante_id)}"
                               data-nome="${escaparHtml(p.nome)}" title="Remover acompanhante"><i class="bi bi-trash"></i></button>`
                    : `<button type="button" class="btn btn-sm btn-outline-danger btn-del-conf"
                               data-conf-id="${escaparHtml(p.registro_id)}" data-nome="${escaparHtml(p.nome)}"
                               title="Excluir titular e seus acompanhantes"><i class="bi bi-trash"></i></button>`;

                const emailLinha = p.tipo === "Titular" && p.email ? `<div class="small text-muted">${escaparHtml(p.email)}</div>` : "";

                return `
                    <tr>
                        <td class="fw-medium">${escaparHtml(p.nome)}${emailLinha}</td>
                        <td>${badgeTipo}</td>
                        <td>${escaparHtml(p.parentesco)}</td>
                        <td>${escaparHtml(p.vinculado_a)}</td>
                        <td>${badgeFaixa}</td>
                        <td class="text-nowrap">${escaparHtml(p.telefone)}</td>
                        <td class="small text-muted">${escaparHtml(p.observacoes || "-")}</td>
                        <td class="text-end">${btnExcluir}</td>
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
                    <tr>
                        <td>
                            <div class="d-flex align-items-center gap-2">
                                <img src="${escaparHtml(item.imagem_src || window.FALLBACK_GIFT_SVG)}" alt="${escaparHtml(item.nome)}"
                                     class="admin-gift-thumb" data-fallback="gift" referrerpolicy="no-referrer" loading="lazy">
                                <div>
                                    <div class="fw-medium">${escaparHtml(item.nome)}${semFoto}</div>
                                    <small class="text-muted">${escaparHtml(item.descricao)}</small>
                                </div>
                            </div>
                        </td>
                        <td class="fw-semibold text-nowrap">${formatarMoeda(item.valor)}</td>
                        <td>${loja}</td>
                        <td>${statusBadge}</td>
                        <td>${quemPresenteou}</td>
                        <td class="text-end text-nowrap">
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
                    <tr>
                        <td class="fw-medium">${escaparHtml(p.nome)}</td>
                        <td>${escaparHtml(p.papel)}</td>
                        <td>${escaparHtml(p.par_nome || "-")}</td>
                        <td><code>${escaparHtml(p.usuario)}</code></td>
                        <td><span class="badge ${corChk}">${feitos}/${total}</span></td>
                        <td class="small text-muted">${escaparHtml(p.ultimo_acesso || "Nunca acessou")}</td>
                        <td class="text-end text-nowrap">
                            <button type="button" class="btn btn-sm btn-outline-secondary btn-editar-padrinho" data-id="${escaparHtml(p.id)}" title="Editar">
                                <i class="bi bi-pencil"></i></button>
                            <button type="button" class="btn btn-sm btn-outline-danger btn-excluir-padrinho" data-id="${escaparHtml(p.id)}"
                                    data-nome="${escaparHtml(p.nome)}" title="Excluir"><i class="bi bi-trash"></i></button>
                        </td>
                    </tr>`;
            })
            .join("");
    }

    function renderizarTudo() {
        atualizarCards(estado.stats || {});
        renderizarConvidados();
        renderizarPresentes();
        renderizarPadrinhos();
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
    // Convidados
    // =========================================================
    inputBusca.addEventListener("input", renderizarConvidados);
    document.getElementById("btnAtualizarDados").addEventListener("click", () => carregarDados(true));

    document.getElementById("tbodyConvidados").addEventListener("click", async (event) => {
        const btnAcomp = event.target.closest(".btn-del-acomp");
        if (btnAcomp) {
            const { confId, acompId, nome } = btnAcomp.dataset;
            if (!confirm(`Remover apenas o(a) acompanhante "${nome}"?`)) return;
            const { ok, data } = await api(`/api/admin/confirmacoes/${confId}/acompanhantes/${acompId}`, { method: "DELETE" });
            ok ? aplicarResumo(data, "Acompanhante removido.") : window.showToast(data.erro || "Erro ao remover acompanhante.", "danger");
            return;
        }

        const btnConf = event.target.closest(".btn-del-conf");
        if (btnConf) {
            const { confId, nome } = btnConf.dataset;
            if (!confirm(`Excluir a confirmação inteira de "${nome}" (incluindo acompanhantes vinculados)?`)) return;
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
            if (!confirm(`Deseja excluir o presente "${nome}"?`)) return;
            const { ok, data } = await api(`/api/admin/presentes/${id}`, { method: "DELETE" });
            ok ? aplicarResumo(data, "Presente excluído.") : window.showToast(data.erro || "Erro ao excluir presente.", "danger");
            return;
        }

        const btnLiberar = event.target.closest(".btn-liberar-presente");
        if (btnLiberar) {
            if (!confirm("Liberar este presente para ficar disponível novamente?")) return;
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
    // Padrinhos — CRUD com validação
    // =========================================================
    function abrirModalPadrinho(p = null) {
        formPadrinho.reset();
        erroPadrinho.classList.add("d-none");
        formPadrinho.querySelectorAll(".is-invalid").forEach((el) => el.classList.remove("is-invalid"));
        inputSenhaPadrinho.type = "password";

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
            if (!confirm(`Excluir o acesso de "${nome}"? Os recados dele no mural também serão removidos.`)) return;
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
    });

    const btnAddPresentesCasa = document.getElementById("btnAddPresentesCasa");

if (btnAddPresentesCasa) {
    btnAddPresentesCasa.addEventListener("click", async () => {
        if (!confirm("Deseja adicionar os presentes de casa (base Havan) que ainda não estão cadastrados?")) {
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

            if (typeof showToast === "function") {
                showToast(msg);
            } else {
                alert(msg);
            }

            window.location.reload();
        } catch (err) {
            alert(err.message || "Erro ao conectar com o servidor.");
        } finally {
            btnAddPresentesCasa.disabled = false;
            btnAddPresentesCasa.innerHTML = textoOriginal;
        }
    });
}

    // Renderização inicial
    carregarDados(false);
});
