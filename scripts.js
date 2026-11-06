const start = () => {
    const nav = document.getElementById("nav");
    const toggle = document.querySelector(".nav-toggle");

    const band = document.querySelector(".band");
    const onScroll = () => {
        nav.classList.toggle("scrolled", window.scrollY > 8);
        if (!band) return;
        const rect = band.getBoundingClientRect();
        nav.classList.toggle("on-light", rect.top < 72 && rect.bottom > 72);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });

    const setMenu = (open) => {
        nav.classList.toggle("open", open);
        toggle.setAttribute("aria-expanded", String(open));
        toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    };

    const activateStep = (id) => {
        document.querySelectorAll(".step").forEach((step) => {
            const button = step.querySelector("button");
            const on = button.dataset.step === id;
            step.classList.toggle("active", on);
            button.setAttribute("aria-selected", String(on));
        });
        document.querySelectorAll(".visual-panel").forEach((panel) => {
            panel.classList.toggle("active", panel.dataset.step === id);
        });
    };

    const applyFilters = () => {
        const year = document.querySelector(".chip.active").dataset.year;
        const query = document.getElementById("pub-search").value.trim().toLowerCase();
        const rows = document.querySelectorAll(".pub");
        rows.forEach((row) => {
            const yearOk = year === "all" || row.dataset.year === year;
            const textOk = !query || row.textContent.toLowerCase().includes(query);
            row.hidden = !(yearOk && textOk);
        });
        document.getElementById("pub-empty").hidden = [...rows].some((row) => !row.hidden);
    };

    document.addEventListener("click", (event) => {
        if (event.target.closest(".nav-toggle")) {
            setMenu(!nav.classList.contains("open"));
            return;
        }
        if (event.target.closest(".nav-links a")) {
            setMenu(false);
            return;
        }
        const stepButton = event.target.closest(".step button");
        if (stepButton) {
            activateStep(stepButton.dataset.step);
            return;
        }
        const chip = event.target.closest(".chip");
        if (chip) {
            document.querySelectorAll(".chip").forEach((item) => item.classList.toggle("active", item === chip));
            applyFilters();
            return;
        }
        const roleHead = event.target.closest(".role-head");
        if (roleHead) {
            const role = roleHead.closest(".role");
            const open = role.classList.toggle("open");
            roleHead.setAttribute("aria-expanded", String(open));
        }
    });

    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape") setMenu(false);
    });

    document.getElementById("pub-search").addEventListener("input", applyFilters);

    const links = document.querySelectorAll(".nav-links a");
    const sections = ["archive", "research", "experience", "honors", "studio"]
        .map((id) => document.getElementById(id))
        .filter(Boolean);
    const spy = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            links.forEach((link) => {
                link.classList.toggle("active", link.getAttribute("href") === `#${entry.target.id}`);
            });
        });
    }, { rootMargin: "-40% 0px -50% 0px", threshold: 0.01 });
    sections.forEach((section) => spy.observe(section));
};

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
} else {
    start();
}
