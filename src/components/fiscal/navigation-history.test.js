import assert from "node:assert/strict";
import test from "node:test";
import { INITIAL_NAVIGATION, readNavigation, navigationState, nextNavigation, canGoBack } from "./navigation-history.ts";

const modules = ["dashboard", "produtos", "atualizacao-individual", "configuracoes"];

test("histórico fiscal começa no dashboard e não volta para fora do aplicativo pelo botão", () => {
  assert.deepEqual(readNavigation(null, modules), INITIAL_NAVIGATION);
  assert.equal(canGoBack(INITIAL_NAVIGATION), false);
});

test("histórico fiscal segue a ordem de navegação e ignora cliques repetidos", () => {
  const products = nextNavigation(INITIAL_NAVIGATION, "produtos");
  const individual = nextNavigation(products, "atualizacao-individual");
  const settings = nextNavigation(individual, "configuracoes");
  assert.equal(nextNavigation(settings, "configuracoes"), settings);
  assert.equal(settings.depth, 3);
  assert.equal(canGoBack(settings), true);
  const history = [INITIAL_NAVIGATION, products, individual, settings].map((entry) => navigationState({}, entry));
  assert.equal(readNavigation(history[2], modules).moduleId, "atualizacao-individual");
  assert.equal(readNavigation(history[1], modules).moduleId, "produtos");
  assert.equal(canGoBack(readNavigation(history[0], modules)), false);
  assert.equal(readNavigation(history[2], modules).depth, 2);
});

test("histórico fiscal rejeita módulos desconhecidos e estados inválidos", () => {
  for (const entry of [
    { moduleId: "inexistente", depth: 1 },
    { moduleId: "produtos", depth: -1 },
    { moduleId: "produtos", depth: 0 },
    { moduleId: "produtos", depth: 1.5 },
    { moduleId: "produtos", depth: "2" },
  ]) assert.deepEqual(readNavigation(navigationState({}, entry), modules), INITIAL_NAVIGATION);
});

test("dashboard revisitado pode voltar e o estado não sobrescreve outros campos", () => {
  const dashboard = nextNavigation(nextNavigation(INITIAL_NAVIGATION, "produtos"), "dashboard");
  const state = navigationState({ other: 42 }, dashboard);
  assert.equal(state.other, 42);
  assert.equal(canGoBack(readNavigation(state, modules)), true);
});
