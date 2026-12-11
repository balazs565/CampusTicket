const form = document.querySelector("#ticket-form");
const submit = form.querySelector("button");
const formMessage = document.querySelector("#form-message");
const list = document.querySelector("#tickets");
const listMessage = document.querySelector("#list-message");
const instance = document.querySelector("#instance");
const instanceDot = document.querySelector("#instance-dot");
const refresh = document.querySelector("#refresh");
const summary = document.querySelector("#summary");

const dateFormat = new Intl.DateTimeFormat("hu-HU", {
  dateStyle: "medium",
  timeStyle: "short",
});

function showMessage(element, message = "", isError = false) {
  element.textContent = message;
  element.hidden = message.length === 0;
  element.classList.toggle("error", isError);
}

async function request(path, method = "GET", data) {
  let response;
  try {
    response = await fetch(path, {
      method,
      headers: data ? { "Content-Type": "application/json" } : {},
      body: data ? JSON.stringify(data) : undefined,
    });
  } catch {
    instance.textContent = "—";
    instanceDot.classList.remove("available");
    throw new Error("A kapcsolat megszakadt. Próbáld újra.");
  }
  const identifier = response.headers.get("X-API-Instance");
  instance.textContent = identifier || "—";
  instanceDot.classList.toggle("available", Boolean(identifier));
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(body?.error || "A kérés sikertelen. Próbáld újra.");
  }
  return body;
}

function ticketRow(ticket) {
  const row = document.createElement("li");
  row.className = "ticket";

  const info = document.createElement("div");
  const title = document.createElement("h3");
  title.textContent = ticket.title;
  const meta = document.createElement("p");
  meta.className = "ticket-meta";
  meta.textContent = `#${ticket.id} · ${ticket.location} · ${dateFormat.format(new Date(ticket.created_at))}`;
  info.append(title, meta);

  const actions = document.createElement("div");
  actions.className = "ticket-actions";
  const resolved = ticket.status === "resolved";
  const badge = document.createElement("span");
  badge.className = resolved ? "badge resolved" : "badge";
  badge.textContent = resolved ? "Megoldva" : "Nyitott";
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = resolved ? "Újranyitás" : "Lezárás";
  button.setAttribute("aria-label", `${button.textContent} – #${ticket.id} ${ticket.title}`);
  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      const updated = await request(`/api/tickets/${ticket.id}`, "PATCH", {
        status: resolved ? "open" : "resolved",
      });
      row.replaceWith(ticketRow(updated));
      showMessage(listMessage, `A(z) #${ticket.id} hibajegy állapota frissült.`);
    } catch (error) {
      showMessage(listMessage, error.message, true);
    } finally {
      button.disabled = false;
    }
  });
  actions.append(badge, button);
  row.append(info, actions);
  return row;
}

async function loadTickets() {
  refresh.disabled = true;
  try {
    const tickets = await request("/api/tickets");
    list.replaceChildren(...tickets.map(ticketRow));
    summary.textContent = tickets.length === 100
      ? "A legutóbbi 100 hibajegy"
      : `${tickets.length} hibajegy`;
    showMessage(listMessage, tickets.length ? "" : "Még nincs bejelentett hibajegy.");
  } catch (error) {
    showMessage(listMessage, error.message, true);
  } finally {
    refresh.disabled = false;
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  submit.disabled = true;
  showMessage(formMessage);
  try {
    const ticket = await request("/api/tickets", "POST", Object.fromEntries(new FormData(form)));
    form.reset();
    showMessage(formMessage, `A(z) #${ticket.id} hibajegy rögzítve.`);
    await loadTickets();
  } catch (error) {
    showMessage(formMessage, error.message, true);
  } finally {
    submit.disabled = false;
  }
});

refresh.addEventListener("click", loadTickets);
loadTickets();
