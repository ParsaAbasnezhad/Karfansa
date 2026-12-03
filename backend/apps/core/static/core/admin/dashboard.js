document.addEventListener("DOMContentLoaded", () => {
  const dataNode = document.getElementById("ka-dashboard-data");
  if (!dataNode || typeof Chart === "undefined") return;

  const data = JSON.parse(dataNode.textContent || "{}");
  const charts = new Map();

  const theme = () => {
    const styles = getComputedStyle(document.documentElement);
    const token = (name) => styles.getPropertyValue(name).trim();
    return {
      text: token("--ka-text"),
      border: token("--ka-border"),
      palette: Array.from({ length: 6 }, (_, index) => token(`--ka-chart-${index + 1}`)),
      error: token("--ka-error"),
    };
  };

  const definitions = {
    users: (colors) => ({
      type: "line",
      datasets: [{ label: "ثبت‌نام", borderColor: colors.palette[0], backgroundColor: `${colors.palette[0]}26`, fill: true, tension: 0.25 }],
    }),
    companies: (colors) => ({
      type: "line",
      datasets: [{ label: "شرکت", borderColor: colors.palette[1], backgroundColor: `${colors.palette[1]}26`, fill: true, tension: 0.25 }],
    }),
    publications: (colors) => ({
      type: "line",
      datasets: [{ label: "انتشار", borderColor: colors.palette[4], backgroundColor: `${colors.palette[4]}26`, fill: true, tension: 0.25 }],
    }),
    product_status: (colors) => ({
      type: "doughnut",
      datasets: [{ label: "محصول", backgroundColor: colors.palette }],
    }),
    verification: (colors) => ({
      type: "doughnut",
      datasets: [{ label: "احراز هویت", backgroundColor: colors.palette }],
    }),
    opportunity_categories: (colors) => ({
      type: "bar",
      datasets: [{ label: "فرصت تجاری", backgroundColor: colors.palette[0], borderRadius: 5 }],
      indexAxis: "y",
    }),
    reviews: (colors) => ({
      type: "line",
      datasets: [
        { label: "تأیید", borderColor: colors.palette[0], backgroundColor: `${colors.palette[0]}26`, fill: true, tension: 0.25 },
        { label: "رد", borderColor: colors.error, backgroundColor: `${colors.error}26`, fill: true, tension: 0.25 },
      ],
    }),
    provinces: (colors) => ({
      type: "bar",
      datasets: [{ label: "کسب‌وکار", backgroundColor: colors.palette[0], borderRadius: 5 }],
      indexAxis: "y",
    }),
  };

  const options = (definition, colors) => ({
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    color: colors.text,
    indexAxis: definition.indexAxis,
    plugins: {
      legend: { labels: { color: colors.text, usePointStyle: true, boxWidth: 8, font: { family: "Vazirmatn" } } },
      tooltip: { titleFont: { family: "Vazirmatn" }, bodyFont: { family: "Vazirmatn" } },
    },
    scales: definition.type === "line" || definition.type === "bar" ? {
      x: { grid: { display: false }, ticks: { color: colors.text, font: { family: "Vazirmatn" } } },
      y: { beginAtZero: true, grid: { color: colors.border }, ticks: { color: colors.text, precision: 0, font: { family: "Vazirmatn" } } },
    } : undefined,
  });

  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const canvas = entry.target;
      const key = canvas.dataset.chart;
      const series = data[key];
      const makeDefinition = definitions[key];
      if (!series || !makeDefinition) {
        observer.unobserve(canvas);
        continue;
      }

      const colors = theme();
      const definition = makeDefinition(colors);
      const datasets = definition.datasets.map((dataset, index) => ({
        ...dataset,
        data: key === "reviews" ? index === 0 ? series.approved : series.rejected : series.values,
      }));
      const chart = new Chart(canvas, {
        type: definition.type,
        data: { labels: series.labels, datasets },
        options: options(definition, colors),
      });
      charts.set(key, chart);
      observer.unobserve(canvas);
    }
  }, { rootMargin: "100px" });

  document.querySelectorAll("canvas[data-chart]").forEach((canvas) => observer.observe(canvas));

  new MutationObserver(() => {
    const colors = theme();
    for (const [key, chart] of charts) {
      const definition = definitions[key](colors);
      definition.datasets.forEach((dataset, index) => Object.assign(chart.data.datasets[index], dataset));
      chart.options.color = colors.text;
      chart.options.plugins.legend.labels.color = colors.text;
      if (chart.options.scales) {
        chart.options.scales.x.ticks.color = colors.text;
        chart.options.scales.y.ticks.color = colors.text;
        chart.options.scales.y.grid.color = colors.border;
      }
      chart.update("none");
    }
  }).observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
});
