/**
 * Altura real da área visível em --app-height (usada por #root em index.css).
 * No Android o 100dvh às vezes fica desatualizado quando a barra do sistema aparece/desaparece (ex.: ao
 * voltar à app): a página fica mais alta do que o ecrã e o fundo do painel de baixo fica cortado até
 * um refresh. A altura da janela (layout viewport: não muda com o teclado nem com zoom) acompanha-as.
 */
function update() {
  document.documentElement.style.setProperty("--app-height", `${document.documentElement.clientHeight}px`);
}

window.addEventListener("resize", update);
window.addEventListener("pageshow", update);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") {
    update();
    // a barra do sistema pode só se acomodar depois de a app voltar a aparecer
    setTimeout(update, 300);
  }
});
update();
