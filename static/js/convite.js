document.addEventListener("DOMContentLoaded", () => {
    iniciarContagemRegressiva();
    configurarConfirmacaoLeitura();
    configurarMascaraTelefone();
    configurarValidacaoFormulario();
});

function iniciarContagemRegressiva() {
    const container = document.getElementById("countdownContainer");
    if (!container) return;

    const targetIso = container.dataset.targetDate;
    const targetTime = new Date(targetIso).getTime();

    const elDays = document.getElementById("cdDays");
    const elHours = document.getElementById("cdHours");
    const elMinutes = document.getElementById("cdMinutes");
    const elSeconds = document.getElementById("cdSeconds");

    function atualizar() {
        const agora = Date.now();
        const diff = targetTime - agora;

        if (diff <= 0) {
            elDays.textContent = "00";
            elHours.textContent = "00";
            elMinutes.textContent = "00";
            elSeconds.textContent = "00";
            return;
        }

        const dias = Math.floor(diff / (1000 * 60 * 60 * 24));
        const horas = Math.floor((diff / (1000 * 60 * 60)) % 24);
        const minutos = Math.floor((diff / (1000 * 60)) % 60);
        const segundos = Math.floor((diff / 1000) % 60);

        elDays.textContent = String(dias).padStart(2, "0");
        elHours.textContent = String(horas).padStart(2, "0");
        elMinutes.textContent = String(minutos).padStart(2, "0");
        elSeconds.textContent = String(segundos).padStart(2, "0");
    }

    atualizar();
    setInterval(atualizar, 1000);
}

function configurarConfirmacaoLeitura() {
    const check = document.getElementById("checkLeitura");
    const btn = document.getElementById("btnConfirmarLeitura");
    const boxPendente = document.getElementById("boxLeituraPendente");
    const boxLiberado = document.getElementById("boxLocalLiberado");

    if (!check || !btn || !boxPendente || !boxLiberado) return;

    check.addEventListener("change", () => {
        btn.disabled = !check.checked;
    });

    btn.addEventListener("click", async () => {
        if (!check.checked) return;
        btn.disabled = true;
        btn.innerHTML = '<span class="spinner-border spinner-border-sm me-2"></span>Liberando localização...';

        try {
            const resp = await fetch("/api/confirmar-leitura", { method: "POST" });
            const data = await window.lerJsonSeguro(resp);
            if (!resp.ok || !data.ok) {
                throw new Error(data.erro || "Não foi possível liberar a localização.");
            }

            document.getElementById("localNome").textContent = data.local || "";
            document.getElementById("localEndereco").textContent = data.endereco || "";
            document.getElementById("localReferencia").textContent = data.referencia || "";
            document.getElementById("btnAbrirMaps").href = data.maps_url || "#";
            document.getElementById("btnAbrirWaze").href = data.waze_url || "#";

            const boxMapa = document.getElementById("boxMapaEmbed");
            const iframeMapa = document.getElementById("iframeMapaEvento");
            if (boxMapa && iframeMapa && data.maps_embed_url) {
                iframeMapa.src = data.maps_embed_url;
                boxMapa.classList.remove("d-none");
            }

            const heroLocal = document.getElementById("heroLocalTexto");
            if (heroLocal && data.local) {
                heroLocal.textContent = data.local;
            }

            boxPendente.classList.add("d-none");
            boxLiberado.classList.remove("d-none");
            window.showToast("Localização liberada com sucesso!", "success");
        } catch (err) {
            window.showToast(err.message || "Erro ao liberar localização.", "danger");
            btn.disabled = false;
            btn.innerHTML = '<i class="bi bi-unlock me-2"></i>Confirmar Leitura e Liberar Localização';
        }
    });
}

function aplicarMascaraTelefone(valor) {
    const digitos = valor.replace(/\D/g, "").slice(0, 11);

    if (digitos.length <= 2) {
        return digitos ? `(${digitos}` : "";
    }
    if (digitos.length <= 6) {
        return `(${digitos.slice(0, 2)}) ${digitos.slice(2)}`;
    }
    if (digitos.length <= 10) {
        return `(${digitos.slice(0, 2)}) ${digitos.slice(2, 6)}-${digitos.slice(6)}`;
    }
    return `(${digitos.slice(0, 2)}) ${digitos.slice(2, 7)}-${digitos.slice(7)}`;
}

function configurarMascaraTelefone() {
    const inputTelefone = document.getElementById("telefone");
    if (!inputTelefone) return;

    if (inputTelefone.value) {
        inputTelefone.value = aplicarMascaraTelefone(inputTelefone.value);
    }

    inputTelefone.addEventListener("input", (event) => {
        event.target.value = aplicarMascaraTelefone(event.target.value);
    });
}

function configurarValidacaoFormulario() {
    const form = document.getElementById("formIdentificacao");
    if (!form) return;

    form.addEventListener("submit", (event) => {
        const nome = document.getElementById("nome");
        const telefone = document.getElementById("telefone");
        const digitosTelefone = telefone.value.replace(/\D/g, "");
        const partesNome = nome.value.trim().split(/\s+/).filter((p) => p.length >= 2);

        let valido = true;

        if (!nome.value.trim() || partesNome.length < 2) {
            nome.classList.add("is-invalid");
            valido = false;
        } else {
            nome.classList.remove("is-invalid");
        }

        if (digitosTelefone.length < 10) {
            telefone.classList.add("is-invalid");
            valido = false;
        } else {
            telefone.classList.remove("is-invalid");
        }

        if (!valido) {
            event.preventDefault();
            event.stopPropagation();
        }
    });
}
