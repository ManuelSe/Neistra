// Select the presentation shell before loading any workspace/API/renderer code.
const session = /^#presentation=([\w-]+)$/.exec(window.location.hash)?.[1];
if (!window.isSecureContext) {
  const warning = document.createElement("p");
  warning.setAttribute("role", "alert");
  warning.textContent = "This connection is insecure. For remote access, restart Neistra with --cert-file and --key-file and open the trusted HTTPS address.";
  document.body.append(warning);
} else if (session) {
  void import("./presentation/entry").then(({ mountPresentation }) => mountPresentation(session));
} else {
  void import("./workspace");
}
