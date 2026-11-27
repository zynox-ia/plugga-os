import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { modalidadeApos } from "../app/lib/modalidade-de-entrada.ts";

describe("modalidade de entrada: anel de foco só com teclado", () => {
  it("qualquer toque do mouse, caneta ou dedo vira modo mouse", () => {
    assert.equal(modalidadeApos({ tipo: "pointerdown" }, "teclado"), "mouse");
    assert.equal(modalidadeApos({ tipo: "pointerdown" }, "mouse"), "mouse");
    assert.equal(modalidadeApos({ tipo: "pointerdown" }, undefined), "mouse");
  });
  it("as teclas de navegação (Tab, setas, Home, End, PageUp, PageDown) viram modo teclado", () => {
    for (const tecla of ["Tab", "ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"]) {
      assert.equal(modalidadeApos({ tipo: "keydown", tecla }, "mouse"), "teclado", tecla);
    }
  });
  it("digitar, Enter, Espaço, Escape e modificadores sozinhos não mudam o modo", () => {
    for (const tecla of ["a", "1", "Enter", " ", "Escape", "Backspace", "Shift", "Control", "Alt", "Meta", "CapsLock"]) {
      assert.equal(modalidadeApos({ tipo: "keydown", tecla }, "mouse"), "mouse", tecla);
      assert.equal(modalidadeApos({ tipo: "keydown", tecla }, "teclado"), "teclado", tecla);
      assert.equal(modalidadeApos({ tipo: "keydown", tecla }, undefined), undefined, tecla);
    }
  });
});
