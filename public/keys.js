const announce = document.getElementById("announce");

document.addEventListener("click", async (event) => {
  const field = event.target.closest(".link");
  if (field) field.select();

  const button = event.target.closest(".copy");
  if (!button) return;
  try {
    await navigator.clipboard.writeText(button.dataset.link);
    button.textContent = "Copied";
    announce.textContent = "Link copied";
  } catch {
    button.closest(".key").querySelector(".link").select();
    button.textContent = "Selected, now copy it";
    announce.textContent = "Link selected";
  }
  setTimeout(() => {
    button.textContent = "Copy link";
    announce.textContent = "";
  }, 2500);
});

document.addEventListener("submit", (event) => {
  const message = event.target.dataset.confirm;
  if (message && !window.confirm(message)) {
    event.preventDefault();
    return;
  }
  // Stops a double click from making two keys.
  event.target.querySelector("button[type=submit]").disabled = true;
});

// Coming back with the browser's Back button can restore a disabled button.
window.addEventListener("pageshow", () => {
  for (const button of document.querySelectorAll("button[type=submit]")) button.disabled = false;
});
