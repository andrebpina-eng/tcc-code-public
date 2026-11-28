const API = (window.TCC_API_URL || "").replace(/\/$/, "");
const MODULOS = ["modulo-1", "modulo-2"];
const CAMPOS = [
  { chave: "potencia", titulo: "Potência", unidade: "W", max: 150, casas: 2 },
  { chave: "tensao", titulo: "Tensão", unidade: "V", max: 25, casas: 2 },
  { chave: "corrente", titulo: "Corrente", unidade: "A", max: 9, casas: 2 },
  { chave: "temperatura", titulo: "Temperatura", unidade: "°C", max: 65, casas: 1 }
];
const TZ_MS = 3 * 60 * 60 * 1000; // Fortaleza: UTC-3
const PONTOS_DIA = 144; // Placeholder zerado somente enquanto nao ha dados.
const ATUALIZAR_SERIE_DIA_MS = 300000; // Grafico completo atualizado a cada 5 minutos.
const raiz = document.getElementById("modulos");
const seletorDia = document.getElementById("dia-analisado");
const seletorDiaSimulado = document.getElementById("dia-simulado");
const campoDiaSimulado = document.getElementById("campo-dia-simulado");
const tituloDataSelecionada = document.getElementById("titulo-data-selecionada");
const notaDataSelecionada = document.getElementById("nota-data-selecionada");
const PERIODOS = Object.freeze({
  escolher: {
    min: "2026-01-01", max: "2026-06-30",
    titulo: "Data experimental (LEA)",
    nota: "Período disponível: 01/01/2026 - 30/06/2026",
    acessibilidade: "Selecionar data experimental do LEA"
  },
  simulados: {
    min: "2026-11-12", max: "2026-11-20",
    titulo: "Data simulada (ESP32)",
    nota: "Período de ensaio: 12/11/2026 - 20/11/2026",
    acessibilidade: "Selecionar dia das medições simuladas da ESP32"
  }
});
// Cada fonte lembra a própria data, evitando reaproveitar o dia da outra.
const datasPorFonte = { escolher: "2026-01-01", simulados: "2026-11-20" };
const apiStatus = document.getElementById("api-status");
const estados = new Map(MODULOS.map(id => [id, {
  leituras: [], selecionado: 0, hover: null, contexto: "", temEnvios: false, escalas: {},
  ultimaOriginal: null, energiaDiaWh: 0, energiaBaseDiaWh: 0,
  energiaFinal: {"0":null,"1":null}, extrasEnergia: {"0":0,"1":0}, ultimoResumoMs:0
}]));
const ele = id => document.getElementById(id);
const lerMinutos = timestamp => {
  const data = new Date(Date.parse(timestamp) - TZ_MS);
  return data.getUTCHours() * 60 + data.getUTCMinutes();
};
const horario = timestamp => {
  const minutos = lerMinutos(timestamp);
  return String(Math.floor(minutos / 60)).padStart(2, "0") + ":" +
         String(minutos % 60).padStart(2, "0");
};
const horarioExato = timestamp => {
  const d = new Date(Date.parse(timestamp) - TZ_MS);
  return d.toISOString().slice(11, 19);
};
const dataHoraFortaleza = timestamp => {
  const d = new Date(Date.parse(timestamp) - TZ_MS).toISOString();
  return d.slice(8, 10) + "/" + d.slice(5, 7) + "/" + d.slice(0, 4) +
    " às " + d.slice(11, 19) + " (UTC−3)";
};
const dataFortaleza = () => new Date(Date.now() - TZ_MS).toISOString().slice(0, 10);
const formatarData = iso => iso.split("-").reverse().join("/");
const valor = (numero, casas = 2) => Number(numero || 0).toFixed(casas);

// Modelo HTML compartilhado pelos dois módulos; nenhuma marcação longa fica no JavaScript.
async function criarModulos() {
  const resposta = await fetch("./modulo.html");
  if (!resposta.ok) throw new Error("Não foi possível carregar modulo.html (HTTP " + resposta.status + ")");
  const documento = new DOMParser().parseFromString(await resposta.text(), "text/html");
  const modelo = documento.querySelector("#modulo-template");
  if (!modelo || !modelo.content.firstElementChild) {
    throw new Error("Template #modulo-template ausente ou vazio em modulo.html");
  }

  for (const id of MODULOS) {
    const numero = id.slice(-1);
    const modulo = modelo.content.firstElementChild.cloneNode(true);
    modulo.id = "cartao-" + id;

    // IDs específicos mantêm os seletores e gráficos independentes entre módulos.
    modulo.querySelectorAll("[data-id-prefix]").forEach(elemento => {
      elemento.id = elemento.dataset.idPrefix + "-" + id;
    });
    modulo.querySelector('[data-field="titulo"]').textContent = "Módulo " + numero;
    const foto = modulo.querySelector(".foto");
    foto.src = "images/modulo-" + numero + ".jpg";
    foto.alt = "Foto do módulo fotovoltaico " + numero;
    // Mantém a interface legível caso algum arquivo de foto não esteja disponível.
    foto.addEventListener("error", () => {
      if (!foto.src.includes("images.unsplash.com")) {
        foto.src = "https://images.unsplash.com/photo-1508514177221-188b1cf16e9d?auto=format&fit=crop&w=1200&q=80";
      }
    });
    const campoHora = modulo.querySelector(".campo-hora");
    campoHora.htmlFor = "hora-" + id;
    campoHora.querySelector("select").ariaLabel = "Horário das medições do Módulo " + numero;
    modulo.querySelectorAll(".grafico-interativo").forEach(container => {
      container.dataset.modulo = id;
      const canvas = container.querySelector("canvas");
      canvas.setAttribute("aria-label",
        "Gráfico interativo de " + container.dataset.campo + ", módulo " + numero);
    });

    raiz.appendChild(modulo);
    const seletorModo = modulo.querySelector(".campo-modo-hora select");
    seletorModo.addEventListener("change", () => {
      atualizarControlesHorario(id);
      if (seletorModo.value === "recentes") {
        const estado = estados.get(id);
        estado.selecionado = Math.max(0, estado.leituras.length - 1);
        const seletorHorario = ele("hora-" + id);
        if (estado.leituras.length) seletorHorario.value = String(estado.selecionado);
        atualizarMedicoes(id);
        desenharGraficos(id);
      }
    });
    modulo.querySelector(".campo-hora select").addEventListener("change", event => {
      selecionar(id, Number(event.target.value));
    });
    for (const campo of CAMPOS) {
      const container = modulo.querySelector('[data-campo="' + campo.chave + '"]');
      const canvas = container.querySelector("canvas");
      canvas.addEventListener("pointermove", event => {
        if (event.pointerType === "touch") return;
        mostrarHover(id, campo, event);
      });
      canvas.addEventListener("pointerleave", () => ocultarHover(id, campo.chave));
      canvas.addEventListener("pointerdown", event => {
        const pos = indiceMaisProximo(id, canvas, event.clientX);
        if (pos < 0) return;
        selecionar(id, pos);
        mostrarTooltip(id, campo, pos);
        if (event.pointerType === "touch") ocultarHover(id, campo.chave, false);
      });
      canvas.addEventListener("keydown", event => {
        if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
        event.preventDefault();
        const atual = estados.get(id);
        selecionar(id, Math.max(0, Math.min(atual.leituras.length - 1,
          atual.selecionado + (event.key === "ArrowRight" ? 1 : -1))));
      });
    }
  }
}

function dadosZerados() {
  const dia = dataFortaleza();
  const base = Date.parse(dia + "T00:00:00-03:00");
  return Array.from({ length: PONTOS_DIA }, (_, i) => ({
    timestamp: new Date(base + i * 600000).toISOString(),
    potencia: 0, tensao: 0, corrente: 0, temperatura: 0,
    energiaWh: 0, simulado: false
  }));
}
function indiceDoMeioDia(leituras) {
  if (!leituras.length) return 0;
  let indice = 0, distancia = Infinity;
  leituras.forEach((r, i) => {
    const d = Math.abs(lerMinutos(r.timestamp) - 720);
    if (d < distancia) { distancia = d; indice = i; }
  });
  return indice;
}
function atualizarControlesHorario(id) {
  const hoje = seletorDia.value === "hoje";
  const modo = ele("modo-hora-" + id).value;
  ele("campo-modo-hora-" + id).hidden = !hoje;
  ele("campo-hora-" + id).hidden = hoje && modo !== "escolher";
}

// "contexto" guarda o dia e o tipo para preservar a seleção enquanto atualizamos.
function carregarLeituras(id, leituras, contexto, rotulo, temEnvios = false) {
  const estado = estados.get(id);
  const mesmoContexto = estado.contexto === contexto;
  const anteriormente = mesmoContexto ? estado.leituras[estado.selecionado]?.timestamp : null;
  estado.leituras = [...leituras].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  estado.escalas = Object.fromEntries(CAMPOS.map(campo => [
    campo.chave, window.TCCEscala.calcular(estado.leituras, campo.chave, campo.max)
  ]));
  estado.contexto = contexto;
  estado.temEnvios = temEnvios;
  estado.hover = null;
  const hoje = contexto.startsWith("hoje:");
  const modoRecente = hoje && ele("modo-hora-" + id).value === "recentes";

  if (modoRecente) {
    estado.selecionado = Math.max(0, estado.leituras.length - 1);
  } else if (anteriormente && estado.leituras.length) {
    const igual = estado.leituras.findIndex(r => r.timestamp === anteriormente);
    if (igual >= 0) {
      estado.selecionado = igual;
    } else {
      const referencia = Date.parse(anteriormente);
      estado.selecionado = estado.leituras.reduce((melhor, r, i) =>
        Math.abs(Date.parse(r.timestamp) - referencia) <
        Math.abs(Date.parse(estado.leituras[melhor].timestamp) - referencia) ? i : melhor, 0);
    }
  } else {
    estado.selecionado = hoje ? Math.max(0, estado.leituras.length - 1) :
      indiceDoMeioDia(estado.leituras);
  }

  const seletor = ele("hora-" + id);
  seletor.replaceChildren();
  estado.leituras.forEach((r, i) => {
    const opcao = document.createElement("option");
    opcao.value = String(i);
    opcao.textContent = hoje ? horarioExato(r.timestamp) : horario(r.timestamp);
    seletor.add(opcao);
  });
  seletor.disabled = estado.leituras.length === 0;
  if (estado.leituras.length) seletor.value = String(estado.selecionado);
  ele("descricao-" + id).textContent = hoje
    ? (temEnvios ? "Hoje • medições recebidas da ESP32" : "Hoje • aguardando medições da ESP32")
    : rotulo + " • " + formatarData(contexto.slice(contexto.indexOf(":") + 1));
  atualizarControlesHorario(id);
  atualizarMedicoes(id);
  desenharGraficos(id);
}

function atualizarMedicoes(id) {
  const estado = estados.get(id);
  const faixa = estado.leituras[estado.selecionado];
  const hoje = estado.contexto.startsWith("hoje:");
  const simuladoHistorico = estado.contexto.startsWith("simulados:");
  const atual = hoje && estado.temEnvios
    ? (ele("modo-hora-" + id).value === "recentes"
      ? estado.ultimaOriginal : faixa?.original)
    : (simuladoHistorico ? faixa?.original : faixa);
  for (const campo of CAMPOS) {
    const node = ele(campo.chave + "-" + id);
    node.textContent = atual ? valor(atual[campo.chave], campo.casas) + " " + campo.unidade : "—";
  }
  ele("energia-" + id).textContent = atual ? valor(atual.energiaWh) + " Wh" : "—";
  const primeiro = estado.leituras[0], ultimo = estado.leituras.at(-1);
  const energiaPeriodo = (hoje || simuladoHistorico) ? estado.energiaDiaWh
    : (primeiro && ultimo ? Math.max(0, ultimo.energiaWh -
       (primeiro.energiaWhInicial ?? primeiro.energiaWh)) : 0);
  ele("energia-dia-" + id).textContent = estado.leituras.length ? valor(energiaPeriodo) + " Wh" : "—";
  ele("rotulo-energia-dia-" + id).textContent = "Energia no dia analisado";

  const ultima = ele("ultima-atualizacao-" + id);
  ultima.hidden = !hoje;
  if (hoje) {
    if (estado.temEnvios && estado.ultimaOriginal) {
      ultima.textContent = "Última atualização das medições: " +
        dataHoraFortaleza(estado.ultimaOriginal.timestamp);
      ele("nota-" + id).textContent = atual
        ? ("Leitura selecionada: " + dataHoraFortaleza(atual.timestamp) +
           (atual.simulado ? " • Dados simulados enviados pela ESP32" : " • Medição da ESP32"))
        : "Aguardando medições da ESP32.";
    } else {
      ultima.textContent = "Última atualização: nenhuma leitura recebida hoje";
      ele("nota-" + id).textContent =
        "Aguardando medições da ESP32. Valores zerados apenas para demonstração.";
    }
  } else if (simuladoHistorico) {
    ele("nota-" + id).textContent = atual
      ? horarioExato(atual.timestamp) +
        " • Leitura original simulada da ESP32. Gráficos: médias de 5 minutos."
      : "Nenhuma medição simulada da ESP32 encontrada neste dia para este módulo.";
  } else {
    ele("nota-" + id).textContent = atual
      ? horario(atual.timestamp) + " • Média de " + atual.quantidade +
        " medição(ões) experimentais do LEA nesse intervalo de 5 minutos."
      : "Nenhuma medição experimental encontrada neste dia para este módulo.";
  }
}

function selecionar(id, indice) {
  const estado = estados.get(id);
  if (!Number.isInteger(indice) || indice < 0 || indice >= estado.leituras.length) return;
  if (seletorDia.value === "hoje" && ele("modo-hora-" + id).value === "recentes") {
    // Selecionar um ponto no gráfico passa automaticamente ao modo de horário específico.
    ele("modo-hora-" + id).value = "escolher";
    atualizarControlesHorario(id);
  }
  estado.selecionado = indice;
  ele("hora-" + id).value = String(indice);
  atualizarMedicoes(id);
  desenharGraficos(id);
}

function geometria(canvas) {
  const box = canvas.getBoundingClientRect();
  const w = Math.max(240, box.width || 520), h = Math.max(210, box.height || 245);
  return { w, h, l: 52, r: w - 16, t: 18, b: h - 33 };
}
function xPonto(registro, g) { return g.l + lerMinutos(registro.timestamp)/1440 * (g.r-g.l); }
function yPonto(valorNumerico, escala, g) {
  const valor = Math.max(escala.min, Math.min(escala.max, valorNumerico));
  return g.b - (valor-escala.min)/(escala.max-escala.min)*(g.b-g.t);
}
function pintarGrafico(id, campo) {
  const canvas = ele("graf-" + campo.chave + "-" + id);
  const g = geometria(canvas);
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const larguraReal = Math.round(g.w * dpr), alturaReal = Math.round(g.h * dpr);
  if (canvas.width !== larguraReal || canvas.height !== alturaReal) {
    canvas.width = larguraReal;
    canvas.height = alturaReal;
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, g.w, g.h);
  ctx.font = '12px system-ui, sans-serif';
  ctx.textBaseline = "middle";
  const estado = estados.get(id);
  const leituras = estado.leituras;
  const escala = estado.escalas[campo.chave] || {min:0,max:campo.max,passo:campo.max/4};

  for (let i = 0; i <= 4; i++) {
    const y = g.t + (g.b-g.t) * i/4;
    ctx.strokeStyle = "#334f6c";
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(g.l,y); ctx.lineTo(g.r,y); ctx.stroke();
    ctx.fillStyle = "#a8bed6";
    ctx.textAlign = "right";
    const marca = escala.min + escala.passo * (4-i);
    ctx.fillText(Number(marca.toPrecision(10)).toLocaleString("pt-BR",{
      maximumFractionDigits:6
    }), g.l - 10, y);
  }
  ctx.textAlign = "center";
  for (let h = 0; h <= 24; h += 6) {
    const x = g.l + h/24 * (g.r-g.l);
    ctx.fillStyle = "#a8bed6";
    ctx.fillText(String(h).padStart(2,"0") + "h", x, g.h-14);
  }
  if (!leituras.length) {
    ctx.textAlign = "left";
    ctx.fillStyle = "#a8bed6";
    ctx.fillText("Sem leituras para este dia", g.l+15, g.t+25);
    return;
  }

  ctx.strokeStyle = "#5ac9ff";
  ctx.lineWidth = 2.5;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.beginPath();
  leituras.forEach((r,i) => {
    const x=xPonto(r,g), y=yPonto(r[campo.chave], escala,g);
    const interrupcao = (estado.contexto.startsWith("hoje:") ||
      estado.contexto.startsWith("simulados:")) && i > 0 &&
      Date.parse(r.timestamp) - Date.parse(leituras[i-1].timestamp) > 300000;
    if (i === 0 || interrupcao) ctx.moveTo(x,y); else ctx.lineTo(x,y);
  });
  ctx.stroke();

  const selecionado = leituras[estado.selecionado];
  if (selecionado) {
    const x=xPonto(selecionado,g), y=yPonto(selecionado[campo.chave],escala,g);
    ctx.save();
    ctx.setLineDash([6,5]);
    ctx.strokeStyle = "#f3b970";
    ctx.lineWidth = 1.7;
    ctx.beginPath(); ctx.moveTo(x,g.t); ctx.lineTo(x,g.b); ctx.stroke();
    ctx.restore();
    ctx.beginPath(); ctx.arc(x,y,4,0,Math.PI*2);
    ctx.fillStyle = "#f3b970"; ctx.fill();
    ctx.strokeStyle = "#182b40"; ctx.lineWidth = 1.5; ctx.stroke();
  }
  const hover = estado.hover;
  if (hover && hover.chave === campo.chave) {
    const r = leituras[hover.indice];
    if (!r) return;
    const x=xPonto(r,g), y=yPonto(r[campo.chave],escala,g);
    ctx.save();
    ctx.setLineDash([2,3]);ctx.strokeStyle="#cbeafb";ctx.lineWidth=1;
    ctx.beginPath();ctx.moveTo(x,g.t);ctx.lineTo(x,g.b);ctx.stroke();ctx.restore();
    ctx.beginPath();ctx.arc(x,y,5.5,0,Math.PI*2);
    ctx.fillStyle="#e7f9ff";ctx.fill();ctx.strokeStyle="#1387bf";ctx.lineWidth=2;ctx.stroke();
  }
}
function desenharGraficos(id) { for (const campo of CAMPOS) pintarGrafico(id,campo); }
function indiceMaisProximo(id, canvas, clientX) {
  const leituras = estados.get(id).leituras;
  if (!leituras.length) return -1;
  const g = geometria(canvas);
  const x = clientX - canvas.getBoundingClientRect().left;
  let melhor = 0, distancia = Infinity;
  for (let i=0;i<leituras.length;i++) {
    const d = Math.abs(xPonto(leituras[i],g)-x);
    if (d < distancia) {distancia = d; melhor = i;}
  }
  return melhor;
}
function mostrarTooltip(id, campo, indice) {
  const r = estados.get(id).leituras[indice];
  if (!r) return;
  const grafico = ele("graf-" + campo.chave + "-" + id);
  const tooltip = grafico.parentElement.querySelector(".grafico-tooltip");
  const g = geometria(grafico);
  const x = xPonto(r,g);
  tooltip.textContent = horario(r.timestamp) +
    " • média 5 min  •  " +
    valor(r[campo.chave],campo.casas) + " " + campo.unidade;
  tooltip.style.left = Math.max(90, Math.min(g.w-90,x)) + "px";
  tooltip.hidden = false;
}
function mostrarHover(id,campo,event) {
  const grafico = event.currentTarget;
  const indice = indiceMaisProximo(id,grafico,event.clientX);
  if (indice < 0) return;
  const estado=estados.get(id);
  if (!estado.hover || estado.hover.chave !== campo.chave || estado.hover.indice !== indice) {
    estado.hover = {chave:campo.chave,indice};
    pintarGrafico(id,campo);
  }
  mostrarTooltip(id,campo,indice);
}
function ocultarHover(id, chave, esconderTooltip = true) {
  const estado=estados.get(id);
  if (estado.hover && estado.hover.chave === chave) {
    estado.hover=null;
    pintarGrafico(id,CAMPOS.find(c=>c.chave===chave));
  }
  if (esconderTooltip) ele("graf-"+chave+"-"+id).parentElement.querySelector(".grafico-tooltip").hidden=true;
}

// Consultas idênticas em andamento compartilham uma única requisição HTTP.
const requisicoesPendentes=new Map();
async function consultar(rota) {
  if(requisicoesPendentes.has(rota))return requisicoesPendentes.get(rota);
  const tarefa=(async()=>{
    const r=await TCCAuth.apiFetch(API+rota);
    if(!r.ok)throw new Error("HTTP "+r.status);
    return r.json();
  })();
  requisicoesPendentes.set(rota,tarefa);
  try{return await tarefa}
  finally{requisicoesPendentes.delete(rota)}
}
async function atualizarConexao() {
  if(document.hidden)return;
  if (!API || API.includes("SEU-WORKER")) {
    apiStatus.textContent="Configure a URL do Worker em config.js";
    return;
  }
  try {
    const dispositivos = await consultar("/api/status");
    if(document.hidden)return;
    for (const id of MODULOS) {
      const info = dispositivos.find(x=>x.moduloId===id);
      const chip = ele("online-"+id);
      const online = info && info.online === true;
      chip.className = "status-placa " + (online ? "online" : "offline");
      const mensagem = online
        ? "ESP32 online • enviando dados"
        : "ESP32 offline • sem envio recente";
      chip.lastElementChild.textContent = mensagem;
      chip.title = online && info.ultimaLeitura
        ? "Último envio: " + new Date(info.ultimaLeitura).toLocaleString("pt-BR")
        : "Status baseado em POST autenticado nos últimos 90 segundos";
    }
    apiStatus.textContent = "API na nuvem conectada";
    apiStatus.classList.remove("erro");
  } catch (e) {
    apiStatus.textContent="Falha ao consultar API ("+e.message+")";
    apiStatus.classList.add("erro");
    for (const id of MODULOS) {
      const chip = ele("online-"+id);
      chip.className="status-placa desconhecido";
      chip.lastElementChild.textContent="Conexão não verificada";
    }
  }
}

let versaoConsulta = 0;
// Calendários separados: ensaio ESP32 e dados reais do LEA.

// Consulta completa do dia a cada cinco minutos; a cada 10 s apenas o ultimo
// registro ORIGINAL (sem media). Evita consultas de milhares de linhas a cada poll.
async function carregarHoje(versao) {
  const dia = dataFortaleza();
  await Promise.all(MODULOS.map(async id => {
    const estado = estados.get(id);
    if (estado.contexto !== "hoje:" + dia) {
      estado.ultimaOriginal = null;
      estado.energiaDiaWh = 0;
      estado.energiaBaseDiaWh = 0;
      estado.energiaFinal = {"0":null,"1":null};
      estado.extrasEnergia = {"0":0,"1":0};
      estado.ultimoResumoMs = 0;
      carregarLeituras(id, dadosZerados(), "hoje:" + dia, "Hoje");
    }
    const atualizarSerie = !estado.ultimoResumoMs ||
      Date.now() - estado.ultimoResumoMs >= ATUALIZAR_SERIE_DIA_MS;
    try {
      if (atualizarSerie) {
        const dados = await consultar("/api/leituras-dia?moduloId=" + id + "&dia=" + dia);
        if (document.hidden || versao !== versaoConsulta || seletorDia.value !== "hoje" ||
            dataFortaleza() !== dia) return;
        estado.ultimaOriginal = dados.ultima;
        estado.energiaBaseDiaWh = dados.energiaDiaWh;
        estado.energiaDiaWh = dados.energiaDiaWh;
        estado.energiaFinal = dados.energiaFinal;
        estado.extrasEnergia = {"0":0,"1":0};
        estado.ultimoResumoMs = Date.now();
        carregarLeituras(id, dados.pontos.length ? dados.pontos : dadosZerados(),
          "hoje:" + dia, "Hoje", dados.quantidade > 0);
      } else {
        const dados = await consultar("/api/leituras?moduloId=" + id +
          "&dia=" + dia + "&fonte=esp32&limite=1");
        if (document.hidden || versao !== versaoConsulta || seletorDia.value !== "hoje" ||
            dataFortaleza() !== dia) return;
        const ultima = dados.at(-1);
        if (ultima && (!estado.ultimaOriginal ||
            Date.parse(ultima.timestamp) >= Date.parse(estado.ultimaOriginal.timestamp))) {
          const antesSemEnvios = !estado.temEnvios;
          estado.ultimaOriginal = ultima;
          estado.temEnvios = true;
          const tipo = ultima.simulado ? "1" : "0";
          const ultimaEnergiaNoResumo = estado.energiaFinal[tipo];
          if (ultimaEnergiaNoResumo !== null)
            estado.extrasEnergia[tipo] = Math.max(0, ultima.energiaWh - ultimaEnergiaNoResumo);
          estado.energiaDiaWh = estado.energiaBaseDiaWh +
            estado.extrasEnergia["0"] + estado.extrasEnergia["1"];
          if (antesSemEnvios) estado.ultimoResumoMs = 0;
          atualizarMedicoes(id);
        }
      }
    } catch (erro) {
      if (versao !== versaoConsulta || seletorDia.value !== "hoje") return;
      ele("nota-" + id).textContent = "Falha ao atualizar medições: " + erro.message;
    }
  }));
}

async function alterarDia() {
  const versao = ++versaoConsulta;
  const modo = seletorDia.value;
  const hoje = modo === "hoje";
  campoDiaSimulado.hidden = hoje;

  if (hoje) {
    for (const id of MODULOS) {
      const estado = estados.get(id);
      ele("modo-hora-" + id).value = "recentes";
      estado.ultimoResumoMs = 0;
      estado.ultimaOriginal = null;
      estado.energiaDiaWh = 0;
      estado.energiaBaseDiaWh = 0;
      estado.energiaFinal = {"0":null,"1":null};
      estado.extrasEnergia = {"0":0,"1":0};
      carregarLeituras(id, dadosZerados(), "hoje:" + dataFortaleza(), "Hoje");
    }
    await carregarHoje(versao);
    return;
  }

  for (const id of MODULOS) atualizarControlesHorario(id);
  const periodo = PERIODOS[modo];
  const dia = seletorDiaSimulado.value;
  const contexto = modo === "simulados" ? "simulados:" + dia : "lea:" + dia;
  const rotulo = modo === "simulados"
    ? "Dados simulados da ESP32" : "Dados experimentais do LEA";
  if (!periodo || !/^2026-\d{2}-\d{2}$/.test(dia) ||
      dia < periodo.min || dia > periodo.max) {
    for (const id of MODULOS) {
      estados.get(id).energiaDiaWh = 0;
      carregarLeituras(id, [], contexto, rotulo);
      ele("nota-" + id).textContent = "Selecione uma data válida no período indicado.";
    }
    return;
  }
  for (const id of MODULOS)
    ele("descricao-" + id).textContent = "Carregando " + formatarData(dia) + "...";
  await Promise.all(MODULOS.map(async id => {
    try {
      const dados = modo === "simulados"
        // Somente registros de POST da ESP32 marcados como simulados.
        ? await consultar("/api/leituras-dia?moduloId=" + id +
          "&dia=" + dia + "&simulado=1")
        // Registros experimentais do LEA, armazenados em blocos independentes.
        : await consultar("/api/leituras?moduloId=" + id +
          "&dia=" + dia + "&fonte=lea&limite=3000");
      if (versao !== versaoConsulta || seletorDia.value !== modo ||
          seletorDiaSimulado.value !== dia) return;
      if (modo === "simulados") {
        const estado = estados.get(id);
        estado.energiaDiaWh = dados.energiaDiaWh;
        estado.ultimaOriginal = dados.ultima;
        carregarLeituras(id, dados.pontos, contexto, rotulo, dados.quantidade > 0);
      } else {
        estados.get(id).energiaDiaWh = 0;
        carregarLeituras(id, window.TCCLea.agruparPorCincoMinutos(dados),
          contexto, rotulo);
      }
    } catch (erro) {
      if (versao !== versaoConsulta || seletorDia.value !== modo ||
          seletorDiaSimulado.value !== dia) return;
      estados.get(id).energiaDiaWh = 0;
      carregarLeituras(id, [], contexto, rotulo);
      ele("nota-" + id).textContent = "Erro ao carregar os dados: " + erro.message;
    }
  }));
}

async function atualizarHoje() {
  if(document.hidden || seletorDia.value !== "hoje")return;
  await carregarHoje(++versaoConsulta);
}

function configurarCalendario() {
  const modo = seletorDia.value;
  const periodo = PERIODOS[modo];
  campoDiaSimulado.hidden = !periodo;
  if (!periodo) return;
  tituloDataSelecionada.textContent = periodo.titulo;
  notaDataSelecionada.textContent = periodo.nota;
  seletorDiaSimulado.setAttribute("aria-label", periodo.acessibilidade);
  seletorDiaSimulado.min = periodo.min;
  seletorDiaSimulado.max = periodo.max;
  const lembrada = datasPorFonte[modo];
  seletorDiaSimulado.value = lembrada >= periodo.min && lembrada <= periodo.max
    ? lembrada : periodo.min;
}

// A primeira renderização precisa aguardar o arquivo HTML do modulo.
async function inicializar() {
  try {
    await criarModulos();
    seletorDia.addEventListener("change", () => {
      configurarCalendario();
      alterarDia();
    });
    seletorDiaSimulado.addEventListener("change", () => {
      const modo = seletorDia.value;
      if (PERIODOS[modo]) datasPorFonte[modo] = seletorDiaSimulado.value;
      alterarDia();
    });
    window.addEventListener("resize", () => {
      for (const id of MODULOS) desenharGraficos(id);
    });
    if (typeof ResizeObserver !== "undefined") {
      const observador = new ResizeObserver(() => {
        for (const id of MODULOS) desenharGraficos(id);
      });
      observador.observe(raiz);
    }
    configurarCalendario();
    // Desativa os intervalos com a aba em segundo plano. Ao voltar,
    // a ESP32 continua enviando normalmente e buscamos o dado mais recente.
    let statusTimer=null,hojeTimer=null,ativo=false,primeiraVez=true;
    function controlarVisibilidade(){
      if(document.hidden){
        if(statusTimer!==null)clearInterval(statusTimer);
        if(hojeTimer!==null)clearInterval(hojeTimer);
        statusTimer=null;hojeTimer=null;ativo=false;
        ++versaoConsulta; // descarta respostas que chegam com a aba oculta
        return;
      }
      if(ativo)return;
      ativo=true;
      atualizarConexao();
      if(primeiraVez){
        primeiraVez=false;
        alterarDia();
      }else atualizarHoje();
      statusTimer=setInterval(atualizarConexao,15000);
      hojeTimer=setInterval(atualizarHoje,10000);
    }
    document.addEventListener("visibilitychange",controlarVisibilidade);
    window.addEventListener("pagehide",()=>{
      if(statusTimer!==null)clearInterval(statusTimer);
      if(hojeTimer!==null)clearInterval(hojeTimer);
      statusTimer=null;hojeTimer=null;ativo=false;
      ++versaoConsulta;
    });
    window.addEventListener("pageshow",controlarVisibilidade);
    controlarVisibilidade();
  } catch (erro) {
    console.error("Falha ao inicializar o dashboard:", erro);
    apiStatus.textContent = "Erro ao carregar os módulos. Atualize a página.";
    apiStatus.classList.add("erro");
  }
}
// Nenhum dado é consultado antes da validação do token pelo Worker.
TCCAuth.requireAuth().then(ok=>{if(ok)inicializar()});
