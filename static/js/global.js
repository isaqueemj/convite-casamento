/* =========================================================
   Funções globais compartilhadas por todas as páginas.
   (Este é o ÚNICO arquivo global — o antigo static.js era uma
   cópia idêntica e foi removido para evitar execução duplicada.)
   ========================================================= */
(function () {
    if (window.__globalJsCarregado) return; // proteção contra inclusão dupla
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

    // Imagem padrão servida localmente (static/img/presente-padrao.svg)
    window.FALLBACK_GIFT_SVG = "/static/img/presente-padrao.svg";

    // Fallback automático para qualquer imagem de presente quebrada
    // (404, link externo bloqueado por hotlink, URL que não é imagem etc.)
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

    // Lê respostas JSON com segurança (evita quebrar quando o servidor devolve HTML de erro)
    window.lerJsonSeguro = async function (resp) {
        try {
            return await resp.json();
        } catch {
            return { erro: `Erro inesperado do servidor (HTTP ${resp.status}).` };
        }
    };
})();
