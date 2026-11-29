/* =========================================================
   Funções globais compartilhadas por todas as páginas.
   ========================================================= */
(function () {
    if (window.__globalJsCarregado) return;
    window.__globalJsCarregado = true;

    window.showToast = function (message, variant = "dark") {
        const toastEl = document.getElementById("globalToast");
        const msgEl = document.getElementById("globalToastMessage");
        if (!toastEl || !msgEl || !window.bootstrap) return;

        toastEl.className = `toast align-items-center text-bg-${variant} border-0`;
        msgEl.textContent = message;
        const toast = bootstrap.Toast.getOrCreateInstance(toastEl, { delay: 3500 });
        toast.show();
    };

    /**
     * Modal de confirmação elegante (substitui o pop-up nativo "127.0.0.1:5000 diz").
     * Retorna uma Promise<boolean>.
     */
    window.confirmarAcao = function (mensagem, opcoes = {}) {
        const titulo = opcoes.titulo || "Confirmação";
        const textoConfirmar = opcoes.textoConfirmar || "Confirmar";
        const textoCancelar = opcoes.textoCancelar ?? "Cancelar";
        const variante = opcoes.variante || "gold"; // 'gold', 'danger', 'success', 'dark'
        const icone = opcoes.icone || (variante === "danger" ? "bi-exclamation-triangle-fill" : "bi-heart-fill");
        const href = opcoes.href || "";

        return new Promise((resolve) => {
            let modalEl = document.getElementById("globalConfirmModal");
            if (!modalEl) {
                modalEl = document.createElement("div");
                modalEl.id = "globalConfirmModal";
                modalEl.className = "modal fade";
                modalEl.tabIndex = -1;
                modalEl.setAttribute("aria-hidden", "true");
                modalEl.innerHTML = `
                    <div class="modal-dialog modal-dialog-centered" style="max-width: 440px;">
                        <div class="modal-content border-0 shadow-lg rounded-4 overflow-hidden">
                            <div class="modal-body p-4 text-center">
                                <div id="globalConfirmIconWrap" class="mx-auto mb-3 d-flex align-items-center justify-content-center rounded-circle"
                                     style="width: 56px; height: 56px; background-color: var(--gold-soft); color: var(--gold-dark); font-size: 1.5rem;">
                                    <i id="globalConfirmIcon" class="bi bi-heart-fill"></i>
                                </div>
                                <h5 id="globalConfirmTitle" class="section-title fs-4 mb-2"></h5>
                                <p id="globalConfirmMessage" class="text-muted small mb-4" style="line-height: 1.6; white-space: pre-line;"></p>
                                <div class="d-flex justify-content-center flex-wrap gap-2">
                                    <button type="button" class="btn btn-outline-secondary px-4 rounded-pill" id="globalConfirmCancelBtn" data-bs-dismiss="modal"></button>
                                    <a class="btn px-4 rounded-pill text-decoration-none" id="globalConfirmOkBtn" role="button"></a>
                                </div>
                            </div>
                        </div>
                    </div>
                `;
                document.body.appendChild(modalEl);
            }

            const titleEl = document.getElementById("globalConfirmTitle");
            const msgEl = document.getElementById("globalConfirmMessage");
            const okBtn = document.getElementById("globalConfirmOkBtn");
            const cancelBtn = document.getElementById("globalConfirmCancelBtn");
            const iconEl = document.getElementById("globalConfirmIcon");
            const iconWrap = document.getElementById("globalConfirmIconWrap");

            titleEl.textContent = titulo;
            msgEl.textContent = mensagem;
            cancelBtn.textContent = textoCancelar;
            cancelBtn.classList.toggle("d-none", textoCancelar === "" || textoCancelar === false);
            okBtn.textContent = textoConfirmar;
            iconEl.className = `bi ${icone}`;

            if (href) {
                okBtn.setAttribute("href", href);
                okBtn.setAttribute("target", "_blank");
                okBtn.setAttribute("rel", "noopener noreferrer");
            } else {
                okBtn.removeAttribute("href");
                okBtn.removeAttribute("target");
                okBtn.removeAttribute("rel");
            }

            if (variante === "danger") {
                okBtn.className = "btn btn-danger px-4 rounded-pill text-decoration-none";
                iconWrap.style.backgroundColor = "#fde8e8";
                iconWrap.style.color = "#dc3545";
            } else if (variante === "success") {
                okBtn.className = "btn btn-success px-4 rounded-pill text-decoration-none";
                iconWrap.style.backgroundColor = "#e6f6ec";
                iconWrap.style.color = "#198754";
            } else {
                okBtn.className = "btn btn-gold px-4 rounded-pill text-decoration-none";
                iconWrap.style.backgroundColor = "var(--gold-soft)";
                iconWrap.style.color = "var(--gold-dark)";
            }

            const bsModal = bootstrap.Modal.getOrCreateInstance(modalEl);
            let respondido = false;

            const limpar = () => {
                okBtn.removeEventListener("click", onOk);
                modalEl.removeEventListener("hidden.bs.modal", onHidden);
            };

            const onOk = (e) => {
                if (!href) e.preventDefault();
                respondido = true;
                limpar();
                bsModal.hide();
                resolve(true);
            };

            const onHidden = () => {
                limpar();
                if (!respondido) resolve(false);
            };

            okBtn.addEventListener("click", onOk);
            modalEl.addEventListener("hidden.bs.modal", onHidden);
            bsModal.show();
        });
    };

    // Imagem padrão servida localmente (static/img/presente-padrao.svg)
    window.FALLBACK_GIFT_SVG = "/static/img/presente-padrao.svg";

    // Fallback automático para qualquer imagem de presente quebrada
    document.addEventListener(
        "error",
        (event) => {
            const target = event.target;
            if (
                target &&
                target.tagName === "IMG" &&
                target.dataset.fallback === "gift" &&
                !target.dataset.fallbackAplicado
            ) {
                target.dataset.fallbackAplicado = "1";
                target.src = window.FALLBACK_GIFT_SVG;
            }
        },
        true
    );

    // Lê respostas JSON com segurança
    window.lerJsonSeguro = async function (resp) {
        try {
            return await resp.json();
        } catch {
            return { erro: `Erro inesperado do servidor (HTTP ${resp.status}).` };
        }
    };
})();
