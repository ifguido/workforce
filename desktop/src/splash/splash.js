"use strict";
(() => {
  const order = ["prepare", "onboard", "policy", "gateway", "app"];
  const items = new Map([...document.querySelectorAll("#steps li")].map((li) => [li.dataset.step, li]));
  const message = document.getElementById("message");
  const errorBox = document.getElementById("error");
  const errorText = document.getElementById("error-text");
  const title = document.getElementById("title");
  let current = null;

  function mark(step) {
    const idx = order.indexOf(step);
    if (idx < 0) return;
    current = step;
    order.forEach((s, i) => {
      const li = items.get(s);
      li.className = i < idx ? "done" : i === idx ? "running" : "";
    });
  }

  window.workforceSplash.onStatus((status) => {
    if (status.step === "error") {
      title.textContent = "Workforce could not start";
      if (current) items.get(current).className = "failed";
      message.textContent = status.logs ? `Logs: ${status.logs}` : "";
      errorText.textContent = status.message;
      errorBox.hidden = false;
      return;
    }
    errorBox.hidden = true;
    title.textContent = "Starting your company…";
    if (status.step === "ready") {
      order.forEach((s) => (items.get(s).className = "done"));
      message.textContent = "Opening Workforce…";
      return;
    }
    mark(status.step);
    message.textContent = status.message;
  });

  document.getElementById("retry").addEventListener("click", () => {
    errorBox.hidden = true;
    window.workforceSplash.retry();
  });
  document.getElementById("logs").addEventListener("click", () => window.workforceSplash.openLogs());
  document.getElementById("quit").addEventListener("click", () => window.workforceSplash.quit());
})();
