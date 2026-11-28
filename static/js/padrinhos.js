document.addEventListener("DOMContentLoaded", () => {
    aplicarCoresPaleta();
    configurarChecklist();
    configurarPaleta();
    configurarMural();
});

function aplicarCoresPaleta() {
    document.querySelectorAll(".swatch-cor").forEach((el) => {
        if (el.dataset.bg) {
            el.style.backgroundColor = el.dataset.bg;
        }
    });
}

function configurarChecklist() {
    const checkboxes = document.querySelectorAll(".chk-padrinho");
    const badgeProgresso = document.getElementById("progressoChecklist");
    if (!checkboxes.length || !badgeProgresso) return;

    function atualizarContador() {
        const marcados = Array.from(checkboxes).filter((c) => c.checked).length;
        badgeProgresso.textContent = `${marcados}/${checkboxes.length}`;
    }

    atualizarContador();

    checkboxes.forEach((chk) => {
        chk.addEventListener("change", async () => {
            atualizarContador();
            const payload = {};
            checkboxes.forEach((c) => {
                payload[c.dataset.key] = c.checked;
            });

            try {
                const resp = await fetch("/api/padrinhos/checklist", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(payload),
                });
                if (resp.ok) {
                    window.showToast("Checklist atualizado!", "success");
                } else {
                    window.showToast("Não foi possível salvar o checklist.", "danger");
                }
            } catch {
                window.showToast("Erro de conexão ao salvar o checklist.", "danger");
            }
        });
    });
}

function configurarPaleta() {
    document.querySelectorAll(".btn-copy-color").forEach((btn) => {
        btn.addEventListener("click", async () => {
            const hex = btn.dataset.hex;
            const nome = btn.dataset.nome;
            await copiarTextoSeguro(hex);
            window.showToast(`Cor ${nome} (${hex}) copiada!`, "dark");
        });
    });
}

function configurarMural() {
    const formMsg = document.getElementById("formMensagemPadrinho");
    const textarea = document.getElementById("textoMensagemPadrinho");
    const mural = document.getElementById("muralMensagens");
    const btn = document.getElementById("btnEnviarMsgPadrinho");

    if (!formMsg || !textarea || !mural) return;

    formMsg.addEventListener("submit", async (e) => {
        e.preventDefault();
        const mensagem = textarea.value.trim();
        if (!mensagem) return;

        btn.disabled = true;

        try {
            const resp = await fetch("/api/padrinhos/mensagem", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ mensagem }),
            });
            const data = await resp.json();
            if (!resp.ok) throw new Error(data.erro || "Erro ao publicar.");

            const vazio = document.getElementById("muralVazio");
            if (vazio) vazio.remove();

            const card = document.createElement("div");
            card.className = "p-3 rounded-3 bg-light border";
            card.innerHTML = `
                <div class="d-flex justify-content-between align-items-center mb-1">
                    <strong class="small"></strong>
                    <span class="text-muted" style="font-size: 0.72rem;">agora</span>
                </div>
                <p class="small mb-0 text-dark"></p>
            `;
            card.querySelector("strong").textContent = data.autor;
            card.querySelector("p").textContent = data.mensagem;
            mural.prepend(card);

            textarea.value = "";
            window.showToast("Recado publicado no mural!", "success");
        } catch (err) {
            window.showToast(err.message, "danger");
        } finally {
            btn.disabled = false;
        }
    });
}

async function copiarTextoSeguro(texto) {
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