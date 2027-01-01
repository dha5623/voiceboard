"use strict";

const form = document.querySelector("#feedback-form");
const feedbackList = document.querySelector("#feedback-list");
const formNotice = document.querySelector("#form-notice");
const submitButton = form.querySelector('button[type="submit"]');
const fields = {
  name: document.querySelector("#name"),
  email: document.querySelector("#email"),
  message: document.querySelector("#message")
};

document.querySelector("#year").textContent = String(new Date().getFullYear());
fields.message.addEventListener("input", () => {
  document.querySelector("#char-count").textContent = `${fields.message.value.length} / 2000`;
});

function clearErrors() {
  for (const [key, field] of Object.entries(fields)) {
    field.removeAttribute("aria-invalid");
    document.querySelector(`#${key}-error`).textContent = "";
  }
}

function validateFeedback(values) {
  const errors = {};
  const name = values.name.trim();
  const email = values.email.trim();
  const message = values.message.trim();

  if (name.length < 2 || name.length > 80) errors.name = "Enter a name between 2 and 80 characters.";
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = "Enter a valid email address.";
  if (message.length < 10 || message.length > 2000) errors.message = "Feedback must be between 10 and 2000 characters.";
  return errors;
}

function showNotice(message, type) {
  formNotice.textContent = message;
  formNotice.className = `form-notice ${type}`;
  formNotice.hidden = false;
}

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date);
}

function renderFeedback(items, count) {
  feedbackList.replaceChildren();
  document.querySelector("#feedback-total").textContent = String(count);
  document.querySelector("#hero-count").textContent = String(count);
  feedbackList.setAttribute("aria-busy", "false");

  if (items.length === 0) {
    const empty = document.createElement("div");
    empty.className = "state-card";
    const message = document.createElement("p");
    message.textContent = "No feedback yet. Be the first to share a thought.";
    empty.append(message);
    feedbackList.append(empty);
    return;
  }

  for (const item of items) {
    const card = document.createElement("article");
    card.className = "feedback-card";
    const quote = document.createElement("div");
    quote.className = "quote-mark";
    quote.setAttribute("aria-hidden", "true");
    quote.textContent = "“";
    const message = document.createElement("p");
    message.className = "feedback-message";
    message.textContent = item.message;
    const author = document.createElement("div");
    author.className = "feedback-author";
    const avatar = document.createElement("span");
    avatar.className = "author-avatar";
    avatar.setAttribute("aria-hidden", "true");
    avatar.textContent = item.name.trim().charAt(0).toUpperCase();
    const details = document.createElement("div");
    const name = document.createElement("div");
    name.className = "author-name";
    name.textContent = item.name;
    const date = document.createElement("div");
    date.className = "feedback-date";
    date.textContent = formatDate(item.created_at);
    details.append(name, date);
    author.append(avatar, details);
    card.append(quote, message, author);
    feedbackList.append(card);
  }
}

async function loadFeedback() {
  try {
    const response = await fetch("/api/feedback");
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Could not load feedback.");
    renderFeedback(result.feedback, result.count);
    document.querySelector("#list-error").hidden = true;
  } catch (error) {
    feedbackList.setAttribute("aria-busy", "false");
    feedbackList.innerHTML = "";
    const unavailable = document.createElement("div");
    unavailable.className = "state-card";
    const message = document.createElement("p");
    message.textContent = "Feedback is temporarily unavailable.";
    unavailable.append(message);
    feedbackList.append(unavailable);
    const errorElement = document.querySelector("#list-error");
    errorElement.textContent = error.message;
    errorElement.hidden = false;
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  clearErrors();
  formNotice.hidden = true;

  const values = {
    name: fields.name.value,
    email: fields.email.value,
    message: fields.message.value
  };
  const errors = validateFeedback(values);
  for (const [key, message] of Object.entries(errors)) {
    fields[key].setAttribute("aria-invalid", "true");
    document.querySelector(`#${key}-error`).textContent = message;
  }
  if (Object.keys(errors).length > 0) {
    fields[Object.keys(errors)[0]].focus();
    return;
  }

  submitButton.disabled = true;
  submitButton.querySelector(".submit-label").textContent = "Sending…";
  try {
    const response = await fetch("/api/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: values.name.trim(),
        email: values.email.trim(),
        message: values.message.trim()
      })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Could not submit feedback.");
    form.reset();
    document.querySelector("#char-count").textContent = "0 / 2000";
    showNotice("Thanks for sharing — your feedback is now live.", "success");
    await loadFeedback();
  } catch (error) {
    showNotice(error.message, "error");
  } finally {
    submitButton.disabled = false;
    submitButton.querySelector(".submit-label").textContent = "Send your feedback";
  }
});

loadFeedback();
