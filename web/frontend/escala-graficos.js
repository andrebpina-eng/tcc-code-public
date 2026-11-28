// Escala vertical dinamica para os graficos da pagina Medidas.
// Usa somente as leituras exibidas, sem alterar os valores originais.
(function (global) {
  "use strict";
  const MARCAS = [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
  const DIVISOES = 4;

  function passoLegivel(valor) {
    if (!(valor > 0) || !Number.isFinite(valor)) return 1;
    const grandeza = 10 ** Math.floor(Math.log10(valor));
    const relativo = valor / grandeza;
    return (MARCAS.find(marca => marca >= relativo - 1e-10) ?? 10) * grandeza;
  }

  function calcular(leituras, chave, maximoPadrao) {
    const valores = leituras.map(leitura => leitura[chave])
      .filter(numero => typeof numero === "number" && Number.isFinite(numero));
    // O placeholder zerado de Hoje conserva a escala convencional.
    if (!valores.length || valores.every(numero => numero === 0))
      return {min:0, max:maximoPadrao, passo:maximoPadrao/DIVISOES};

    const menor = Math.min(...valores), maior = Math.max(...valores);
    let limiteInferior, limiteSuperior;
    if (chave === "temperatura") {
      // A temperatura se ajusta tanto ao valor minimo quanto ao maximo.
      const amplitude = Math.max(maior - menor, 5);
      const meio = (menor + maior) / 2;
      limiteInferior = meio - amplitude * 0.6;
      limiteSuperior = meio + amplitude * 0.6;
    } else {
      // Potencia, tensao e corrente preservam a referencia de zero,
      // mas correntes negativas permanecem inteiramente visiveis.
      const amplitude = Math.max(maior - Math.min(0, menor), 0.01);
      limiteInferior = menor < 0 ? menor - amplitude * 0.08 : 0;
      limiteSuperior = Math.max(0, maior) + amplitude * 0.12;
    }

    let passo = passoLegivel((limiteSuperior - limiteInferior)/DIVISOES);
    for (let tentativa=0; tentativa<30; tentativa++) {
      const minimo = limiteInferior<0 || chave==="temperatura"
        ? Math.floor(limiteInferior/passo)*passo : 0;
      const maximo = minimo + DIVISOES*passo;
      if (maximo>=limiteSuperior-Math.max(1e-12,Math.abs(limiteSuperior)*1e-12))
        return {min:minimo, max:maximo, passo};
      passo = passoLegivel(passo*(1+1e-7));
    }
    throw new Error("Não foi possível dimensionar a escala vertical.");
  }
  global.TCCEscala = {calcular};
})(window);
