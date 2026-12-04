import { loadBootstrapSnapshot } from "../app/backendApi.js";
import {
  getAllStations,
  replaceStationsFromSnapshot,
} from "../app/stationManager.js";
import { clearSession } from "../session/session.js";
import { renderHomePage } from "./homePage.js";
import { renderLoginPage } from "./loginPage.js";

export function renderMainMenu(container) {
  container.innerHTML = "";

  const backBtn = document.createElement("button");
  backBtn.className = "back-btn";
  backBtn.classList.add("main-menu-back-btn")
  backBtn.textContent = "← Back";

  backBtn.addEventListener("click", () => {
    renderHomePage(container);
  });

  container.appendChild(backBtn);

  const section = document.createElement("section");
  section.className = "main-menu-page";

  section.innerHTML = `
        <h1>

        Main Menu

        </h1>

        <div
        class="main-menu-buttons"
        >

        </div>
    `;

  container.appendChild(section);

  const buttonContainer = section.querySelector(".main-menu-buttons");

  const renderStationButtons = () => {
    buttonContainer.replaceChildren();
    const stations = Object.values(getAllStations());

    if (stations.length === 0) {
      const emptyMessage = document.createElement("p");
      emptyMessage.textContent = "No stations are available.";
      buttonContainer.appendChild(emptyMessage);
      return;
    }

    stations.forEach((station) => {
    const procedureBtn = document.createElement("button");

    procedureBtn.className = "menu-btn procedure-btn";

    procedureBtn.textContent = `${station.procedureName}`;

    procedureBtn.dataset.type = "procedure";

    procedureBtn.dataset.stationId = station.id;

    const questionBtn = document.createElement("button");

    questionBtn.className = "menu-btn question-btn";

    questionBtn.textContent = `${station.questionName}`;

    questionBtn.dataset.type = "question";

    questionBtn.dataset.stationId = station.id;

      buttonContainer.append(procedureBtn);
      buttonContainer.append(questionBtn);
    });
  };

  buttonContainer.textContent = "Loading stations...";
  loadBootstrapSnapshot()
    .then((snapshot) => {
      if (!container.contains(section)) return;
      replaceStationsFromSnapshot(snapshot?.stations);
      renderStationButtons();
    })
    .catch(() => {
      // Keep the hydrated local snapshot available if the server is offline.
      if (container.contains(section)) renderStationButtons();
    });

  buttonContainer.addEventListener("click", (e) => {
    const btn = e.target.closest(".menu-btn");

    if (!btn) {
      return;
    }

    const stationId = btn.dataset.stationId;
    const type = btn.dataset.type;

    clearSession("session");

    renderLoginPage(container, stationId, type);
  });
}
