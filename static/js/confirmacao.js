document.addEventListener("DOMContentLoaded", () => {
    const btnAdd = document.getElementById("btnAddAcompanhante");
    const lista = document.getElementById("listaAcompanhantes");
    const emptyState = document.getElementById("emptyAcompanhantes");
    const form = document.getElementById("formConfirmacao");
    const erroBox = document.getElementById("erroConfirmacao");
    const btnConfirmar = document.getElementById("btnConfirmarPresenca");
    const painelSucesso = document.getElementById("painelSucesso");

    let contadorAcompanhantes = 0;

    function atualizarEstadoVazio() {
        const itens = lista.querySelectorAll(".companion-item");
        emptyState.classList.toggle("d-none", itens.length > 0);
    }

    const PARENTESCOS_PADRAO = ["Pai", "Mãe", "Irmão", "Irmã", "Cônjuge/Parceiro(a)", "Filho(a)"];

    function criarCardAcompanhante(dadosIniciais = null) {
        contadorAcompanhantes += 1;
        const idx = contadorAcompanhantes;

        const wrapper = document.createElement("div");
        wrapper.className = "companion-item";
        wrapper.innerHTML = `
            <div class="d-flex justify-content-between align-items-center mb-2">
                <span class="small fw-semibold text-muted">Acompanhante #${idx}</span>
                <button type="button" class="btn btn-sm btn-outline-danger btn-remove-acomp">
                    <i class="bi bi-trash me-1"></i>Remover
                </button>
            </div>
            <div class="row g-2">
                <div class="col-md-5">
                    <label class="form-label small mb-1">Nome completo <span class="text-danger">*</span></label>
                    <input type="text" class="form-control wedding-input acomp-nome" placeholder="Ex: João Silva" required>
                </div>
                <div class="col-md-4">
                    <label class="form-label small mb-1">Parentesco / Vínculo</label>
                    <select class="form-select wedding-input acomp-parentesco">
                        <option value="Pai">Pai</option>
                        <option value="Mãe">Mãe</option>
                        <option value="Irmão">Irmão</option>
                        <option value="Irmã">Irmã</option>
                        <option value="Cônjuge/Parceiro(a)">Cônjuge/Parceiro(a)</option>
                        <option value="Filho(a)">Filho(a)</option>
                        <option value="Outro">Outro (Primo, Tio, Amigo...)</option>
                    </select>
                </div>
                <div class="col-md-3">
                    <label class="form-label small mb-1">Faixa etária</label>
                    <select class="form-select wedding-input acomp-faixa">
                        <option value="Adulto">Adulto</option>
                        <option value="Criança">Criança</option>
                    </select>
                </div>
                <div class="col-md-6 acomp-outro-wrap d-none">
                    <label class="form-label small mb-1">Qual o vínculo / parentesco? <span class="text-danger">*</span></label>
                    <input type="text" class="form-control wedding-input acomp-parentesco-outro" maxlength="60" placeholder="Ex: Primo, Prima, Tio, Tia, Avô, Amigo(a)...">
                </div>
                <div class="col-md-6 acomp-idade-wrap d-none">
                    <label class="form-label small mb-1">Idade da criança (anos) <span class="text-danger">*</span></label>
                    <input type="number" min="0" max="17" class="form-control wedding-input acomp-idade" placeholder="Ex: 5 (digite 0 para bebê)">
                    <div class="form-text">Informação usada para controle de isenção do buffet.</div>
                </div>
            </div>
        `;

        const inputNome = wrapper.querySelector(".acomp-nome");
        const selectParentesco = wrapper.querySelector(".acomp-parentesco");
        const outroWrap = wrapper.querySelector(".acomp-outro-wrap");
        const inputParentescoOutro = wrapper.querySelector(".acomp-parentesco-outro");
        const selectFaixa = wrapper.querySelector(".acomp-faixa");
        const idadeWrap = wrapper.querySelector(".acomp-idade-wrap");
        const inputIdade = wrapper.querySelector(".acomp-idade");

        selectParentesco.addEventListener("change", () => {
            const ehOutro = selectParentesco.value === "Outro";
            outroWrap.classList.toggle("d-none", !ehOutro);
            inputParentescoOutro.required = ehOutro;
            if (!ehOutro) {
                inputParentescoOutro.value = "";
                inputParentescoOutro.classList.remove("is-invalid");
            } else if (!dadosIniciais) {
                inputParentescoOutro.focus();
            }
        });

        selectFaixa.addEventListener("change", () => {
            const ehCrianca = selectFaixa.value === "Criança";
            idadeWrap.classList.toggle("d-none", !ehCrianca);
            inputIdade.required = ehCrianca;
            if (!ehCrianca) {
                inputIdade.value = "";
                inputIdade.classList.remove("is-invalid");
            } else if (!dadosIniciais) {
                inputIdade.focus();
            }
        });

        wrapper.querySelector(".btn-remove-acomp").addEventListener("click", () => {
            wrapper.remove();
            atualizarEstadoVazio();
        });

        if (dadosIniciais && typeof dadosIniciais === "object") {
            inputNome.value = dadosIniciais.nome || "";
            if (dadosIniciais.parentesco) {
                if (PARENTESCOS_PADRAO.includes(dadosIniciais.parentesco)) {
                    selectParentesco.value = dadosIniciais.parentesco;
                } else {
                    selectParentesco.value = "Outro";
                    outroWrap.classList.remove("d-none");
                    inputParentescoOutro.required = true;
                    if (dadosIniciais.parentesco !== "Outro") {
                        inputParentescoOutro.value = dadosIniciais.parentesco;
                    }
                }
            }
            if (dadosIniciais.faixa_etaria) selectFaixa.value = dadosIniciais.faixa_etaria;
            if (dadosIniciais.faixa_etaria === "Criança") {
                idadeWrap.classList.remove("d-none");
                inputIdade.required = true;
                if (dadosIniciais.idade !== null && dadosIniciais.idade !== undefined) {
                    inputIdade.value = dadosIniciais.idade;
                }
            }
        }

        lista.appendChild(wrapper);
        atualizarEstadoVazio();
        if (!dadosIniciais) {
            inputNome.focus();
        }
    }

    btnAdd.addEventListener("click", () => criarCardAcompanhante());

    try {
        const existente = JSON.parse(form.dataset.existente || "{}");
        if (existente.observacoes) {
            document.getElementById("observacoes").value = existente.observacoes;
        }
        if (Array.isArray(existente.acompanhantes)) {
            existente.acompanhantes.forEach((a) => criarCardAcompanhante(a));
        }
    } catch {
        // sem dados prévios
    }

    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        erroBox.classList.add("d-none");

        const cards = lista.querySelectorAll(".companion-item");
        const acompanhantes = [];
        let mensagemErro = "";

        cards.forEach((card) => {
            const inputNome = card.querySelector(".acomp-nome");
            const selectParentesco = card.querySelector(".acomp-parentesco");
            const inputParentescoOutro = card.querySelector(".acomp-parentesco-outro");
            const selectFaixa = card.querySelector(".acomp-faixa");
            const inputIdade = card.querySelector(".acomp-idade");

            const nome = inputNome.value.trim();
            const parentescoSel = selectParentesco.value;
            const parentescoOutro = (inputParentescoOutro?.value || "").trim();
            const faixa = selectFaixa.value;
            let idade = null;

            if (!nome) {
                inputNome.classList.add("is-invalid");
                mensagemErro = "Preencha o nome completo de todos os acompanhantes adicionados.";
            } else {
                inputNome.classList.remove("is-invalid");
            }

            if (parentescoSel === "Outro") {
                if (parentescoOutro.length < 2) {
                    inputParentescoOutro.classList.add("is-invalid");
                    mensagemErro = mensagemErro || "Especifique o parentesco/vínculo quando selecionar 'Outro' (ex.: Primo, Tia, Amigo).";
                } else {
                    inputParentescoOutro.classList.remove("is-invalid");
                }
            }

            if (faixa === "Criança") {
                const rawIdade = inputIdade.value.trim();
                const numIdade = Number(rawIdade);
                if (rawIdade === "" || Number.isNaN(numIdade) || numIdade < 0 || numIdade > 17) {
                    inputIdade.classList.add("is-invalid");
                    mensagemErro = mensagemErro || "Informe uma idade válida (0 a 17 anos) para todas as crianças.";
                } else {
                    inputIdade.classList.remove("is-invalid");
                    idade = Math.floor(numIdade);
                }
            }

            acompanhantes.push({
                nome,
                parentesco: parentescoSel === "Outro" ? parentescoOutro : parentescoSel,
                parentesco_outro: parentescoOutro,
                faixa_etaria: faixa,
                idade,
            });
        });

        if (mensagemErro) {
            erroBox.textContent = mensagemErro;
            erroBox.classList.remove("d-none");
            return;
        }

        const payload = {
            observacoes: document.getElementById("observacoes").value.trim(),
            acompanhantes,
        };

        btnConfirmar.disabled = true;
        btnConfirmar.innerHTML = '<span class="spinner-border spinner-border-sm me-2"></span>Confirmando...';

        try {
            const response = await fetch("/api/confirmar", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
            });

            const data = await response.json();
            if (!response.ok) {
                throw new Error(data.erro || "Não foi possível concluir a confirmação.");
            }

            sessionStorage.setItem("wa_last_url", data.whatsapp_url);
            sessionStorage.setItem("wa_last_msg", data.mensagem_whatsapp);

            form.classList.add("d-none");
            painelSucesso.classList.remove("d-none");
            document.getElementById("waMensagemTexto").textContent = data.mensagem_whatsapp;
            document.getElementById("btnAbrirWhatsappNovamente").href = data.whatsapp_url;
            document.getElementById("btnIrPresentesAgora").href = data.redirect_url;

            document.getElementById("btnCopiarMensagem").addEventListener("click", async () => {
                await copiarTexto(data.mensagem_whatsapp);
                window.showToast("Mensagem copiada! Agora você pode colar no WhatsApp ou grupo.", "success");
            });

            // Em celulares, window.open após await fetch é bloqueado pelo navegador.
            // Tentamos abrir em nova aba e, se o bloqueador impedir (ou em dispositivos móveis),
            // redirecionamos diretamente para a URL oficial https://wa.me/55...
            const ehMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || "");
            if (ehMobile) {
                setTimeout(() => {
                    window.location.href = data.whatsapp_url;
                }, 400);
            } else {
                const popup = window.open(data.whatsapp_url, "_blank", "noopener,noreferrer");
                if (!popup) {
                    window.location.href = data.whatsapp_url;
                }
            }
        } catch (err) {
            erroBox.textContent = err.message;
            erroBox.classList.remove("d-none");
            btnConfirmar.disabled = false;
            btnConfirmar.innerHTML = '<i class="bi bi-check2-circle me-2"></i>Confirmar Presença e Enviar no WhatsApp';
        }
    });
});

async function copiarTexto(texto) {
    if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(texto);
    } else {
        const area = document.createElement("textarea");
        area.value = texto;
        area.style.position = "fixed";
        area.style.left = "-9999px";
        document.body.appendChild(area);
        area.select();
        document.execCommand("copy");
        area.remove();
    }
}