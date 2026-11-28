document.addEventListener("DOMContentLoaded", () => {
    const modalPresentearEl = document.getElementById("modalPresentear");
    const modalFotoEl = document.getElementById("modalFotoPresente");

    const modalPresentear = modalPresentearEl ? new bootstrap.Modal(modalPresentearEl) : null;
    const modalFoto = modalFotoEl ? new bootstrap.Modal(modalFotoEl) : null;

    let presenteSelecionadoId = null;
    let presenteSelecionadoLoja = "";
    let presenteLightboxAtual = null;
    let timerRedirecionamentoLoja = null;

    configurarBannerWhatsapp();
    configurarFiltros();
    configurarReacoesNasFotos();
    configurarLightboxFotos();
    configurarRoletaAleatoria();
    configurarModalPresentear();

    function extrairDadosDataset(el) {
        return {
            id: el.dataset.id,
            nome: el.dataset.nome,
            descricao: el.dataset.descricao,
            valor: el.dataset.valor,
            loja: el.dataset.loja || el.dataset.link || "",
            status: el.dataset.status,
        };
    }

    function abrirModalPresentearComDados(dados) {
        if (!modalPresentear) return;
        clearInterval(timerRedirecionamentoLoja);

        presenteSelecionadoId = dados.id;
        presenteSelecionadoLoja = dados.loja || "";

        document.getElementById("modalGiftNome").textContent = dados.nome;
        document.getElementById("modalGiftDescricao").textContent = dados.descricao;
        document.getElementById("modalGiftValor").textContent = dados.valor;

        const etapaEscolha = document.getElementById("modalEtapaEscolha");
        const etapaSucesso = document.getElementById("modalEtapaSucesso");
        if (etapaEscolha) etapaEscolha.classList.remove("d-none");
        if (etapaSucesso) etapaSucesso.classList.add("d-none");

        const linkBox = document.getElementById("modalLinkExternoBox");
        const linkBtn = document.getElementById("modalLinkExternoBtn");
        const labelPix = document.getElementById("labelPix");

        if (presenteSelecionadoLoja) {
            linkBtn.href = presenteSelecionadoLoja;
            linkBox.classList.remove("d-none");
            if (labelPix) labelPix.textContent = "Opção 2 — Presentear via Pix";
        } else {
            linkBox.classList.add("d-none");
            if (labelPix) labelPix.textContent = "Presentear via Pix";
        }

        document.getElementById("modalErroPresente").classList.add("d-none");
        modalPresentear.show();
    }

    function configurarBannerWhatsapp() {
        const waUrl = sessionStorage.getItem("wa_last_url");
        const waMsg = sessionStorage.getItem("wa_last_msg");
        const banner = document.getElementById("waRecoveryBanner");

        if (!banner || !waUrl || !waMsg) return;

        banner.classList.remove("d-none");
        banner.classList.add("d-flex");
        document.getElementById("bannerWaLink").href = waUrl;

        document.getElementById("bannerCopyWa").addEventListener("click", async () => {
            await copiarParaAreaTransferencia(waMsg);
            window.showToast("Mensagem de confirmação copiada!", "success");
        });
    }

    function configurarFiltros() {
        const botoes = document.querySelectorAll(".filter-gift-btn");
        const cards = document.querySelectorAll(".gift-col");

        botoes.forEach((btn) => {
            btn.addEventListener("click", () => {
                botoes.forEach((b) => {
                    b.classList.remove("active", "btn-gold");
                    b.classList.add("btn-outline-gold");
                });
                btn.classList.add("active", "btn-gold");
                btn.classList.remove("btn-outline-gold");

                const filtro = btn.dataset.filter;
                cards.forEach((col) => {
                    if (filtro === "todos" || col.dataset.status === filtro) {
                        col.classList.remove("d-none");
                    } else {
                        col.classList.add("d-none");
                    }
                });
            });
        });
    }

    function configurarReacoesNasFotos() {
        const storageKey = "casamento_gift_reactions";
        let reacoes = {};
        try {
            reacoes = JSON.parse(localStorage.getItem(storageKey) || "{}");
        } catch {
            reacoes = {};
        }

        document.querySelectorAll(".btn-gift-react").forEach((btn) => {
            const id = btn.dataset.id;
            const countEl = btn.querySelector(".react-count");

            if (reacoes[id]) {
                btn.classList.add("reacted");
                countEl.textContent = "1";
            }

            btn.addEventListener("click", (event) => {
                event.stopPropagation();
                const ativo = !reacoes[id];
                reacoes[id] = ativo;
                localStorage.setItem(storageKey, JSON.stringify(reacoes));

                btn.classList.toggle("reacted", ativo);
                countEl.textContent = ativo ? "1" : "0";

                if (ativo) {
                    window.showToast("Boa escolha de humor!", "dark");
                }
            });
        });
    }

    function configurarLightboxFotos() {
        if (!modalFoto) return;

        const abrirLightbox = (wrapper) => {
            const imgEl = wrapper.querySelector(".gift-img");
            const col = wrapper.closest(".gift-col");
            const statusAtual = col ? col.dataset.status : wrapper.dataset.status;

            presenteLightboxAtual = {
                ...extrairDadosDataset(wrapper),
                status: statusAtual,
            };

            const lightboxImg = document.getElementById("lightboxImg");
            delete lightboxImg.dataset.fallbackAplicado;
            lightboxImg.src = imgEl ? imgEl.src : window.FALLBACK_GIFT_SVG;
            lightboxImg.alt = presenteLightboxAtual.nome;

            document.getElementById("lightboxNome").textContent = presenteLightboxAtual.nome;
            document.getElementById("lightboxDescricao").textContent = presenteLightboxAtual.descricao;
            document.getElementById("lightboxValor").textContent = presenteLightboxAtual.valor;

            const btnLojaLightbox = document.getElementById("lightboxLojaBtn");
            if (btnLojaLightbox) {
                if (presenteLightboxAtual.loja) {
                    btnLojaLightbox.href = presenteLightboxAtual.loja;
                    btnLojaLightbox.classList.remove("d-none");
                } else {
                    btnLojaLightbox.classList.add("d-none");
                }
            }

            const btnPresentearLightbox = document.getElementById("btnLightboxPresentear");
            if (statusAtual === "disponivel") {
                btnPresentearLightbox.classList.remove("d-none");
            } else {
                btnPresentearLightbox.classList.add("d-none");
            }

            modalFoto.show();
        };

        document.querySelectorAll(".gift-photo-interactive").forEach((wrapper) => {
            wrapper.addEventListener("click", () => abrirLightbox(wrapper));
            wrapper.addEventListener("keydown", (event) => {
                if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    abrirLightbox(wrapper);
                }
            });
        });

        document.getElementById("btnLightboxPresentear").addEventListener("click", () => {
            if (!presenteLightboxAtual) return;
            modalFoto.hide();
            setTimeout(() => abrirModalPresentearComDados(presenteLightboxAtual), 250);
        });
    }

    function configurarRoletaAleatoria() {
        const btnRoleta = document.getElementById("btnPresenteAleatorio");
        if (!btnRoleta) return;

        btnRoleta.addEventListener("click", () => {
            const disponiveis = Array.from(document.querySelectorAll('.gift-col[data-status="disponivel"]'));
            if (disponiveis.length === 0) {
                window.showToast("Todos os presentes já foram escolhidos!", "dark");
                return;
            }

            disponiveis.forEach((col) => col.classList.remove("d-none"));
            btnRoleta.disabled = true;

            let passos = 0;
            const totalPassos = Math.min(12, Math.max(6, disponiveis.length * 2));
            let ultimoCard = null;

            const intervalo = setInterval(() => {
                if (ultimoCard) {
                    ultimoCard.classList.remove("roulette-highlight");
                }

                const sorteadoCol = disponiveis[Math.floor(Math.random() * disponiveis.length)];
                const card = sorteadoCol.querySelector(".gift-card");
                card.classList.add("roulette-highlight");
                ultimoCard = card;
                passos += 1;

                if (passos >= totalPassos) {
                    clearInterval(intervalo);
                    card.scrollIntoView({ behavior: "smooth", block: "center" });

                    const btnPresentear = card.querySelector(".btn-presentear");
                    setTimeout(() => {
                        card.classList.remove("roulette-highlight");
                        btnRoleta.disabled = false;
                        if (btnPresentear) {
                            abrirModalPresentearComDados(extrairDadosDataset(btnPresentear));
                        }
                    }, 700);
                }
            }, 130);
        });
    }

    function configurarModalPresentear() {
        if (!modalPresentear) return;

        const btnCopiarPix = document.getElementById("btnCopiarPix");
        const btnConfirmar = document.getElementById("btnConfirmarPresente");
        const erroBox = document.getElementById("modalErroPresente");
        const inputNome = document.getElementById("nomePresenteador");

        modalPresentearEl.addEventListener("hidden.bs.modal", () => {
            clearInterval(timerRedirecionamentoLoja);
        });

        document.querySelectorAll(".btn-presentear").forEach((btn) => {
            btn.addEventListener("click", () => {
                abrirModalPresentearComDados(extrairDadosDataset(btn));
            });
        });

        btnCopiarPix.addEventListener("click", async () => {
            const chavePix = document.getElementById("modalPixInput").value;
            await copiarParaAreaTransferencia(chavePix);
            window.showToast("Chave Pix copiada com sucesso!", "success");
        });

        btnConfirmar.addEventListener("click", async () => {
            erroBox.classList.add("d-none");
            const nome = inputNome.value.trim();

            if (!nome || nome.length < 3) {
                erroBox.textContent = "Por favor, informe seu nome (mínimo 3 letras) para registrar o presente.";
                erroBox.classList.remove("d-none");
                inputNome.focus();
                return;
            }

            btnConfirmar.disabled = true;
            btnConfirmar.innerHTML = '<span class="spinner-border spinner-border-sm me-2"></span>Registrando...';

            try {
                const response = await fetch(`/api/presentes/${presenteSelecionadoId}/reservar`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ nome }),
                });

                const data = await window.lerJsonSeguro(response);
                if (!response.ok) {
                    throw new Error(data.erro || "Erro ao reservar presente.");
                }

                marcarCardComoPresenteado(presenteSelecionadoId);
                window.showToast("Muito obrigado pelo carinho! Presente registrado com sucesso.", "success");

                const lojaUrl = data.loja_url || presenteSelecionadoLoja;
                const etapaEscolha = document.getElementById("modalEtapaEscolha");
                const etapaSucesso = document.getElementById("modalEtapaSucesso");
                const boxSucessoLoja = document.getElementById("boxSucessoLoja");
                const btnSucessoIrLoja = document.getElementById("btnSucessoIrLoja");

                if (etapaEscolha && etapaSucesso && lojaUrl) {
                    etapaEscolha.classList.add("d-none");
                    etapaSucesso.classList.remove("d-none");
                    boxSucessoLoja.classList.remove("d-none");
                    btnSucessoIrLoja.href = lojaUrl;
                    document.getElementById("textoSucessoPresente").textContent =
                        "Presente reservado em seu nome! Clique abaixo se quiser abrir o site da loja para realizar a compra.";
                } else {
                    modalPresentear.hide();
                }
            } catch (err) {
                erroBox.textContent = err.message;
                erroBox.classList.remove("d-none");
            } finally {
                btnConfirmar.disabled = false;
                btnConfirmar.innerHTML = '<i class="bi bi-heart-fill me-1"></i>Confirmar que vou dar este presente';
            }
        });
    }
});

function marcarCardComoPresenteado(presenteId) {
    const card = document.getElementById(`gift-card-${presenteId}`);
    if (!card) return;

    const col = card.closest(".gift-col");
    if (col) {
        col.dataset.status = "presenteado";
    }

    const wrapper = card.querySelector(".gift-photo-interactive");
    if (wrapper) {
        wrapper.dataset.status = "presenteado";
    }

    const badge = card.querySelector(".gift-status-badge");
    if (badge) {
        badge.className = "badge gift-status-badge bg-secondary text-white";
        badge.innerHTML = '<i class="bi bi-gift-fill me-1"></i>Já presenteado';
    }

    const slot = card.querySelector(".gift-action-slot");
    if (slot) {
        slot.innerHTML = '<span class="small text-muted fst-italic">Presente escolhido</span>';
    }
}

async function copiarParaAreaTransferencia(texto) {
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
