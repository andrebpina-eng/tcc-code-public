// Exibicao dos dados experimentais do LEA em medias aritmeticas de 5 minutos.
// Nenhuma medicao original e alterada no D1; intervalos sem leituras nao sao criados.
// A potencia e a media da potencia MEDIDA na planilha, nunca tensao x corrente.
(function (global) {
  "use strict";
  const CAMPOS = ["potencia", "tensao", "corrente", "temperatura"];

  function agruparPorCincoMinutos(leituras) {
    const grupos = new Map();
    const ordenadas = [...leituras].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
    for (const leitura of ordenadas) {
      const instante = Date.parse(leitura.timestamp);
      if (!Number.isFinite(instante)) throw new Error("Horário inválido nos dados experimentais do LEA.");
      const inicioFaixa = Math.floor(instante / 300000) * 300000;
      let grupo = grupos.get(inicioFaixa);
      if (!grupo) {
        grupo = {
          moduloId: leitura.moduloId,
          timestamp: new Date(inicioFaixa).toISOString(),
          instanteMs: inicioFaixa,
          quantidade: 0,
          energiaWhInicial: leitura.energiaWh,
          energiaWh: leitura.energiaWh,
          origem: "lea",
          simulado: false,
          potencia: 0, tensao: 0, corrente: 0, temperatura: 0
        };
        grupos.set(inicioFaixa, grupo);
      }
      for (const campo of CAMPOS) {
        if (typeof leitura[campo] !== "number" || !Number.isFinite(leitura[campo]))
          throw new Error("Medição inválida no campo " + campo + ".");
        grupo[campo] += leitura[campo];
      }
      grupo.quantidade++;
      // Energia e acumulada na origem: mantemos o primeiro e o ultimo valor
      // para exibir o periodo completo sem calcular energia pela media da potencia.
      grupo.energiaWh = leitura.energiaWh;
    }
    return [...grupos.values()].map(grupo => {
      for (const campo of CAMPOS) grupo[campo] /= grupo.quantidade;
      return grupo;
    });
  }
  global.TCCLea = { agruparPorCincoMinutos };
})(window);
