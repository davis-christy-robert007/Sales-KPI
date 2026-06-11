// Global states
const API_BASE_URL = "/api/v1";
let productsCache = [];
let repsCache = [];

// Chart instances (stored globally to destroy and re-create on updates)
let revenueTrendChart = null;
let categoryShareChart = null;
let regionShareChart = null;

// Table pagination and sorting states
let tableState = {
    skip: 0,
    limit: 10,
    sortBy: "date",
    sortOrder: "desc",
    search: "",
    status: ""
};

// --- DOM Elements ---
document.addEventListener("DOMContentLoaded", () => {
    // Initialize Lucide Icons
    lucide.createIcons();

    // Set default filter dates (default to past 30 days)
    const today = new Date();
    const pastMonth = new Date();
    pastMonth.setDate(today.getDate() - 30);
    
    document.getElementById("filter-start-date").value = formatDate(pastMonth);
    document.getElementById("filter-end-date").value = formatDate(today);

    // Initial setup loads
    initDropdowns().then(() => {
        refreshDashboard();
    });

    // Setup event listeners
    setupEventListeners();
});

// Helper: Format Date object to YYYY-MM-DD
function formatDate(dateObj) {
    const year = dateObj.getFullYear();
    const month = String(dateObj.getMonth() + 1).padStart(2, "0");
    const day = String(dateObj.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

// Helper: Format currency
function formatCurrency(amount) {
    return new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
        minimumFractionDigits: 2
    }).format(amount);
}

// Helper: Format general numbers
function formatNumber(num) {
    return new Intl.NumberFormat("en-US").format(num);
}

// --- Dynamic dropdown builders ---
async function initDropdowns() {
    try {
        // Fetch products and representatives concurrently
        const [prodRes, repsRes] = await Promise.all([
            fetch(`${API_BASE_URL}/products`),
            fetch(`${API_BASE_URL}/reps`)
        ]);

        productsCache = await prodRes.json();
        repsCache = await repsRes.json();

        // 1. Populate rep filter dropdown
        const filterRepSelect = document.getElementById("filter-rep");
        repsCache.forEach(rep => {
            const opt = document.createElement("option");
            opt.value = rep.id;
            opt.textContent = `${rep.name} (${rep.region})`;
            filterRepSelect.appendChild(opt);
        });

        // 2. Populate rep select in Add/Edit modal
        const formRepSelect = document.getElementById("form-rep-select");
        formRepSelect.innerHTML = '<option value="" disabled selected>Select a representative...</option>';
        repsCache.forEach(rep => {
            const opt = document.createElement("option");
            opt.value = rep.id;
            opt.textContent = `${rep.name} (${rep.region})`;
            formRepSelect.appendChild(opt);
        });

        // 3. Populate product select in Add/Edit modal
        const formProductSelect = document.getElementById("form-product-select");
        formProductSelect.innerHTML = '<option value="" disabled selected>Select a product...</option>';
        productsCache.forEach(prod => {
            const opt = document.createElement("option");
            opt.value = prod.id;
            opt.textContent = `${prod.name} - ${formatCurrency(prod.price)} (${prod.category})`;
            formProductSelect.appendChild(opt);
        });

    } catch (err) {
        showToast("Error loading auxiliary dropdown data", "error");
        console.error(err);
    }
}

// --- Fetch & Refresh Dashboard Data ---
async function refreshDashboard() {
    // 1. Pull dashboard parameters
    const start_date = document.getElementById("filter-start-date").value;
    const end_date = document.getElementById("filter-end-date").value;
    const region = document.getElementById("filter-region").value;
    const category = document.getElementById("filter-category").value;
    const representative_id = document.getElementById("filter-rep").value;

    let params = new URLSearchParams();
    if (start_date) params.append("start_date", start_date);
    if (end_date) params.append("end_date", end_date);
    if (region) params.append("region", region);
    if (category) params.append("category", category);
    if (representative_id) params.append("representative_id", representative_id);

    try {
        // Fetch metrics
        const res = await fetch(`${API_BASE_URL}/metrics?${params.toString()}`);
        if (!res.ok) throw new Error("Metrics retrieval failed");
        
        const data = await res.json();
        
        // Update dashboard widgets
        updateKPICards(data);
        renderRevenueTrendChart(data.revenue_trend);
        renderCategoryShareChart(data.category_share);
        renderRegionShareChart(data.region_share);
        renderRepresentativeLeaderboard(data.rep_performance);
        
        // Fetch corresponding table logs
        fetchTableData();

    } catch (err) {
        showToast("Failed to refresh dashboard data", "error");
        console.error(err);
    }
}

// --- Update KPI Display Cards ---
function updateKPICards(data) {
    // Helper to format trends nicely
    function applyTrend(kpi, elementId) {
        const el = document.getElementById(elementId);
        let arrow = "";
        let trendClass = "trend-neutral";

        if (kpi.trend_direction === "up") {
            arrow = '<i data-lucide="arrow-up-right"></i>';
            trendClass = "trend-up";
        } else if (kpi.trend_direction === "down") {
            arrow = '<i data-lucide="arrow-down-left"></i>';
            trendClass = "trend-down";
        } else {
            arrow = '<i data-lucide="minus"></i>';
            trendClass = "trend-neutral";
        }

        el.className = `kpi-trend ${trendClass}`;
        el.innerHTML = `${arrow} ${Math.abs(kpi.change_pct)}%`;
    }

    // Revenue KPI
    document.getElementById("val-revenue").textContent = formatCurrency(data.total_revenue.value);
    applyTrend(data.total_revenue, "trend-revenue");

    // Volume KPI
    document.getElementById("val-volume").textContent = formatNumber(data.sales_count.value);
    applyTrend(data.sales_count, "trend-volume");

    // AOV KPI
    document.getElementById("val-aov").textContent = formatCurrency(data.avg_order_value.value);
    applyTrend(data.avg_order_value, "trend-aov");

    // Achievement KPI
    document.getElementById("val-achievement").textContent = `${data.target_achievement.value.toFixed(1)}%`;
    applyTrend(data.target_achievement, "trend-achievement");
    
    // Animate target achievement progress bar
    const progressVal = Math.min(100, Math.max(0, data.target_achievement.value));
    document.getElementById("progress-achievement").style.width = `${progressVal}%`;

    // Re-create icons dynamically
    lucide.createIcons();
}

// --- Data Visualization: Revenue Trend Chart ---
function renderRevenueTrendChart(trendData) {
    const ctx = document.getElementById("chart-revenue-trend").getContext("2d");
    
    if (revenueTrendChart) {
        revenueTrendChart.destroy();
    }

    const labels = trendData.map(pt => pt.label);
    const revenues = trendData.map(pt => pt.revenue);
    const volumes = trendData.map(pt => pt.volume);

    // Create glowing gradient for line chart background
    const gradient = ctx.createLinearGradient(0, 0, 0, 300);
    gradient.addColorStop(0, "rgba(99, 102, 241, 0.25)");
    gradient.addColorStop(1, "rgba(99, 102, 241, 0.0)");

    revenueTrendChart = new Chart(ctx, {
        type: "line",
        data: {
            labels: labels,
            datasets: [
                {
                    label: "Revenue ($)",
                    data: revenues,
                    borderColor: "#6366f1",
                    borderWidth: 3,
                    pointBackgroundColor: "#00f2fe",
                    pointBorderColor: "#6366f1",
                    pointHoverRadius: 6,
                    tension: 0.35,
                    fill: true,
                    backgroundColor: gradient,
                    yAxisID: "y-rev"
                },
                {
                    label: "Order Volume",
                    data: volumes,
                    type: "bar",
                    backgroundColor: "rgba(168, 85, 247, 0.3)",
                    hoverBackgroundColor: "rgba(168, 85, 247, 0.6)",
                    borderRadius: 4,
                    barPercentage: 0.5,
                    yAxisID: "y-vol"
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    labels: { color: "#8e95b2", font: { family: "Inter" } }
                },
                tooltip: {
                    padding: 12,
                    backgroundColor: "#121624",
                    titleColor: "#fff",
                    bodyColor: "#8e95b2",
                    borderColor: "rgba(255,255,255,0.08)",
                    borderWidth: 1,
                    titleFont: { family: "Outfit", weight: "bold" },
                    bodyFont: { family: "Inter" }
                }
            },
            scales: {
                x: {
                    grid: { color: "rgba(255,255,255,0.03)" },
                    ticks: { color: "#8e95b2", font: { family: "Inter" } }
                },
                "y-rev": {
                    type: "linear",
                    position: "left",
                    grid: { color: "rgba(255,255,255,0.03)" },
                    ticks: {
                        color: "#8e95b2",
                        font: { family: "Inter" },
                        callback: function(value) {
                            return value >= 1000 ? "$" + (value / 1000) + "k" : "$" + value;
                        }
                    }
                },
                "y-vol": {
                    type: "linear",
                    position: "right",
                    grid: { drawOnChartArea: false },
                    ticks: {
                        color: "#8e95b2",
                        font: { family: "Inter" }
                    }
                }
            }
        }
    });
}

// --- Data Visualization: Category Share (Doughnut) ---
function renderCategoryShareChart(catData) {
    const ctx = document.getElementById("chart-category-share").getContext("2d");
    
    if (categoryShareChart) {
        categoryShareChart.destroy();
    }

    const labels = catData.map(pt => pt.category);
    const revenues = catData.map(pt => pt.revenue);

    categoryShareChart = new Chart(ctx, {
        type: "doughnut",
        data: {
            labels: labels,
            datasets: [{
                data: revenues,
                backgroundColor: [
                    "#00f2fe", // Cyan
                    "#a855f7", // Purple
                    "#ec4899", // Pink
                    "#10b981", // Emerald
                ],
                borderWidth: 2,
                borderColor: "#111424"
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            cutout: "70%",
            plugins: {
                legend: {
                    position: "right",
                    labels: { color: "#8e95b2", font: { family: "Inter", size: 11 } }
                },
                tooltip: {
                    padding: 12,
                    backgroundColor: "#121624",
                    borderColor: "rgba(255,255,255,0.08)",
                    borderWidth: 1,
                    callbacks: {
                        label: function(context) {
                            return ` ${context.label}: ${formatCurrency(context.raw)}`;
                        }
                    }
                }
            }
        }
    });
}

// --- Data Visualization: Regional Share (Bar) ---
function renderRegionShareChart(regData) {
    const ctx = document.getElementById("chart-region-share").getContext("2d");
    
    if (regionShareChart) {
        regionShareChart.destroy();
    }

    const labels = regData.map(pt => pt.region);
    const revenues = regData.map(pt => pt.revenue);

    regionShareChart = new Chart(ctx, {
        type: "bar",
        data: {
            labels: labels,
            datasets: [{
                label: "Revenue",
                data: revenues,
                backgroundColor: "rgba(0, 242, 254, 0.4)",
                borderColor: "#00f2fe",
                borderWidth: 1.5,
                borderRadius: 6,
                barPercentage: 0.6
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false },
                tooltip: {
                    padding: 12,
                    backgroundColor: "#121624",
                    borderColor: "rgba(255,255,255,0.08)",
                    borderWidth: 1,
                    callbacks: {
                        label: function(context) {
                            return ` Revenue: ${formatCurrency(context.raw)}`;
                        }
                    }
                }
            },
            scales: {
                x: {
                    grid: { color: "rgba(255,255,255,0.03)" },
                    ticks: { color: "#8e95b2", font: { family: "Inter" } }
                },
                y: {
                    grid: { color: "rgba(255,255,255,0.03)" },
                    ticks: {
                        color: "#8e95b2",
                        font: { family: "Inter" },
                        callback: function(value) {
                            return value >= 1000 ? "$" + (value / 1000) + "k" : "$" + value;
                        }
                    }
                }
            }
        }
    });
}

// --- Render Leaderboard List ---
function renderRepresentativeLeaderboard(repsData) {
    const container = document.getElementById("rep-leaderboard-list");
    container.innerHTML = "";

    if (repsData.length === 0) {
        container.innerHTML = '<div class="text-secondary text-center py-4">No active representative records.</div>';
        return;
    }

    repsData.forEach((rep, index) => {
        const item = document.createElement("div");
        item.className = "rep-leaderboard-item";
        
        const rank = index + 1;
        const targetPercent = Math.min(120, rep.achievement_pct); // Cap graphical progress bar at 120% for visual design

        item.innerHTML = `
            <div class="rep-leaderboard-info">
                <div class="rep-name-area">
                    <span class="rep-rank">${rank}</span>
                    <div>
                        <span class="rep-rep-name">${rep.name}</span>
                        <span class="rep-region-tag">${rep.region}</span>
                    </div>
                </div>
                <div class="rep-rev-area">
                    <div class="rep-achievement-val">${formatCurrency(rep.revenue)}</div>
                    <div class="text-secondary font-xs">Target: ${formatCurrency(rep.target)} (${rep.achievement_pct.toFixed(1)}%)</div>
                </div>
            </div>
            <div class="rep-progress-bar-container">
                <div class="rep-progress-bar-fill" style="width: ${Math.max(0, targetPercent)}%"></div>
            </div>
        `;
        container.appendChild(item);
    });
}

// --- Transaction logs Table Data fetching ---
async function fetchTableData() {
    // Prepare API queries
    const start_date = document.getElementById("filter-start-date").value;
    const end_date = document.getElementById("filter-end-date").value;
    const region = document.getElementById("filter-region").value;
    const category = document.getElementById("filter-category").value;
    const representative_id = document.getElementById("filter-rep").value;

    let params = new URLSearchParams();
    if (start_date) params.append("start_date", start_date);
    if (end_date) params.append("end_date", end_date);
    if (region) params.append("region", region);
    if (category) params.append("category", category);
    if (representative_id) params.append("representative_id", representative_id);

    // Apply pagination and sorting parameters
    params.append("skip", tableState.skip);
    params.append("limit", tableState.limit);
    params.append("sort_by", tableState.sortBy);
    params.append("sort_order", tableState.sortOrder);
    
    if (tableState.search) params.append("search", tableState.search);
    if (tableState.status) params.append("status", tableState.status);

    try {
        const res = await fetch(`${API_BASE_URL}/sales?${params.toString()}`);
        if (!res.ok) throw new Error("Sales records search failed");
        
        const data = await res.json();
        renderTableRows(data.items);
        updateTablePagination(data.total);

    } catch (err) {
        showToast("Error retrieving transaction records", "error");
        console.error(err);
    }
}

// --- Render Table Data Rows ---
function renderTableRows(sales) {
    const tbody = document.getElementById("sales-table-body");
    tbody.innerHTML = "";

    if (sales.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="10" class="text-center text-secondary py-5">
                    <div style="display: flex; flex-direction: column; align-items: center; gap: 8px;">
                        <i data-lucide="inbox" style="width: 32px; height: 32px; color: var(--text-muted);"></i>
                        <span>No transactions match the selected filters.</span>
                    </div>
                </td>
            </tr>
        `;
        lucide.createIcons();
        return;
    }

    sales.forEach(sale => {
        const tr = document.createElement("tr");
        
        // Format status badge
        const badgeClass = `badge badge-${sale.status}`;
        
        tr.innerHTML = `
            <td>${sale.date}</td>
            <td><strong>${sale.representative.name}</strong></td>
            <td><span class="rep-region-tag">${sale.representative.region}</span></td>
            <td>${sale.product.name}</td>
            <td>${sale.product.category}</td>
            <td>${sale.quantity}</td>
            <td>${formatCurrency(sale.unit_price)}</td>
            <td><strong>${formatCurrency(sale.total_amount)}</strong></td>
            <td><span class="${badgeClass}">${sale.status}</span></td>
            <td class="actions-col">
                <div class="action-btn-group">
                    <button class="btn-icon edit" onclick="openEditSaleModal(${sale.id})" title="Edit Transaction">
                        <i data-lucide="edit-3"></i>
                    </button>
                    <button class="btn-icon delete" onclick="openDeleteConfirmModal(${sale.id})" title="Delete Transaction">
                        <i data-lucide="trash-2"></i>
                    </button>
                </div>
            </td>
        `;
        tbody.appendChild(tr);
    });

    lucide.createIcons();
}

// --- Update Pagination UI controls ---
function updateTablePagination(totalCount) {
    const totalPages = Math.max(1, Math.ceil(totalCount / tableState.limit));
    const currentPage = Math.floor(tableState.skip / tableState.limit) + 1;

    document.getElementById("pagination-info").textContent = `Page ${currentPage} of ${totalPages}`;
    
    // Enable/disable buttons
    document.getElementById("btn-prev-page").disabled = (currentPage === 1);
    document.getElementById("btn-next-page").disabled = (currentPage === totalPages);

    // Update table stats summary text
    const startRecord = totalCount === 0 ? 0 : tableState.skip + 1;
    const endRecord = Math.min(totalCount, tableState.skip + tableState.limit);
    document.getElementById("table-summary").textContent = `Showing ${startRecord}-${endRecord} of ${formatNumber(totalCount)} sales records`;
}

// --- Event Listeners Setup ---
function setupEventListeners() {
    // 1. Dashboard Filters change triggers refresh
    const dashboardFilters = ["filter-start-date", "filter-end-date", "filter-region", "filter-category", "filter-rep"];
    dashboardFilters.forEach(id => {
        document.getElementById(id).addEventListener("change", () => {
            tableState.skip = 0; // Reset page
            refreshDashboard();
        });
    });

    // Reset Filters button
    document.getElementById("btn-clear-filters").addEventListener("click", () => {
        const today = new Date();
        const pastMonth = new Date();
        pastMonth.setDate(today.getDate() - 30);
        
        document.getElementById("filter-start-date").value = formatDate(pastMonth);
        document.getElementById("filter-end-date").value = formatDate(today);
        document.getElementById("filter-region").value = "";
        document.getElementById("filter-category").value = "";
        document.getElementById("filter-rep").value = "";
        
        tableState.skip = 0;
        refreshDashboard();
    });

    // 2. Table Controls (Search and Status)
    let searchDebounce;
    document.getElementById("table-search").addEventListener("input", (e) => {
        clearTimeout(searchDebounce);
        searchDebounce = setTimeout(() => {
            tableState.search = e.target.value;
            tableState.skip = 0; // Reset pagination
            fetchTableData();
        }, 300);
    });

    document.getElementById("table-status-filter").addEventListener("change", (e) => {
        tableState.status = e.target.value;
        tableState.skip = 0;
        fetchTableData();
    });

    // 3. Table Column Header Sorting
    const tableHeaders = document.querySelectorAll(".data-table th.sortable");
    tableHeaders.forEach(th => {
        th.addEventListener("click", () => {
            const sortBy = th.getAttribute("data-sort");
            
            // Toggle order if clicking same column, otherwise default to asc
            if (tableState.sortBy === sortBy) {
                tableState.sortOrder = (tableState.sortOrder === "asc") ? "desc" : "asc";
            } else {
                tableState.sortBy = sortBy;
                tableState.sortOrder = "desc"; // Default desc for new cols
            }

            // Update columns sort indicator icons
            tableHeaders.forEach(header => {
                const icon = header.querySelector(".sort-icon");
                if (header.getAttribute("data-sort") === tableState.sortBy) {
                    header.classList.add("active-sort");
                    icon.setAttribute("data-lucide", tableState.sortOrder === "asc" ? "chevron-up" : "chevron-down");
                } else {
                    header.classList.remove("active-sort");
                    icon.setAttribute("data-lucide", "chevrons-up-down");
                }
            });
            
            lucide.createIcons();
            fetchTableData();
        });
    });

    // 4. Pagination Button triggers
    document.getElementById("btn-prev-page").addEventListener("click", () => {
        if (tableState.skip > 0) {
            tableState.skip = Math.max(0, tableState.skip - tableState.limit);
            fetchTableData();
        }
    });

    document.getElementById("btn-next-page").addEventListener("click", () => {
        tableState.skip += tableState.limit;
        fetchTableData();
    });

    // 5. Transaction Modals Event Listeners
    document.getElementById("btn-add-sale").addEventListener("click", () => openAddSaleModal());
    document.getElementById("btn-close-modal").addEventListener("click", closeModal);
    document.getElementById("btn-cancel-sale").addEventListener("click", closeModal);
    
    // Product default unit price mapping automatically
    document.getElementById("form-product-select").addEventListener("change", (e) => {
        const prodId = parseInt(e.target.value);
        const product = productsCache.find(p => p.id === prodId);
        if (product) {
            document.getElementById("form-price").value = product.price;
            calculateModalTotal();
        }
    });

    // Price or Quantity keyups calculate totals dynamically
    document.getElementById("form-qty").addEventListener("input", calculateModalTotal);
    document.getElementById("form-price").addEventListener("input", calculateModalTotal);

    // Save modal submission
    document.getElementById("form-sale").addEventListener("submit", handleFormSubmit);

    // Delete Modals
    document.getElementById("btn-close-delete").addEventListener("click", closeDeleteModal);
    document.getElementById("btn-cancel-delete").addEventListener("click", closeDeleteModal);
    document.getElementById("btn-confirm-delete").addEventListener("click", executeSaleDeletion);
}

// --- CRUD Modals Logic ---

function openAddSaleModal() {
    // Reset Form Fields
    document.getElementById("form-sale").reset();
    document.getElementById("form-sale-id").value = "";
    document.getElementById("form-date").value = formatDate(new Date()); // today
    document.getElementById("form-total-estimate").textContent = "$0.00";
    
    document.getElementById("modal-title").textContent = "Record New Sale";
    document.getElementById("modal-sale").classList.add("show");
}

async function openEditSaleModal(saleId) {
    try {
        const res = await fetch(`${API_BASE_URL}/sales/${saleId}`);
        if (!res.ok) throw new Error("Failed to load sale transaction details");
        
        const sale = await res.json();
        
        // Populate form fields
        document.getElementById("form-sale-id").value = sale.id;
        document.getElementById("form-rep-select").value = sale.representative_id;
        document.getElementById("form-date").value = sale.date;
        document.getElementById("form-product-select").value = sale.product_id;
        document.getElementById("form-qty").value = sale.quantity;
        document.getElementById("form-price").value = sale.unit_price;
        document.getElementById("form-status").value = sale.status;
        
        calculateModalTotal();
        
        document.getElementById("modal-title").textContent = `Modify Sale Transaction #${sale.id}`;
        document.getElementById("modal-sale").classList.add("show");
        
    } catch (err) {
        showToast("Error loading transaction for edit", "error");
        console.error(err);
    }
}

function closeModal() {
    document.getElementById("modal-sale").classList.remove("show");
}

function calculateModalTotal() {
    const qty = parseInt(document.getElementById("form-qty").value) || 0;
    const price = parseFloat(document.getElementById("form-price").value) || 0;
    document.getElementById("form-total-estimate").textContent = formatCurrency(qty * price);
}

// Form submit: Create or Update sale
async function handleFormSubmit(e) {
    e.preventDefault();

    const saleId = document.getElementById("form-sale-id").value;
    const representative_id = parseInt(document.getElementById("form-rep-select").value);
    const date = document.getElementById("form-date").value;
    const product_id = parseInt(document.getElementById("form-product-select").value);
    const quantity = parseInt(document.getElementById("form-qty").value);
    const unit_price = parseFloat(document.getElementById("form-price").value);
    const status = document.getElementById("form-status").value;

    const payload = {
        representative_id,
        product_id,
        date,
        quantity,
        unit_price,
        status
    };

    let url = `${API_BASE_URL}/sales`;
    let method = "POST";

    if (saleId) {
        url = `${API_BASE_URL}/sales/${saleId}`;
        method = "PUT";
    }

    try {
        const res = await fetch(url, {
            method: method,
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify(payload)
        });

        if (!res.ok) {
            const data = await res.json();
            throw new Error(data.detail || "Transaction save failed");
        }

        showToast(saleId ? "Sale record modified successfully!" : "New sale recorded successfully!", "success");
        closeModal();
        refreshDashboard();

    } catch (err) {
        showToast(`Save Error: ${err.message}`, "error");
        console.error(err);
    }
}

// --- Deletion Flow ---
let deleteTargetId = null;

function openDeleteConfirmModal(saleId) {
    deleteTargetId = saleId;
    document.getElementById("modal-delete").classList.add("show");
}

function closeDeleteModal() {
    deleteTargetId = null;
    document.getElementById("modal-delete").classList.remove("show");
}

async function executeSaleDeletion() {
    if (!deleteTargetId) return;

    try {
        const res = await fetch(`${API_BASE_URL}/sales/${deleteTargetId}`, {
            method: "DELETE"
        });

        if (!res.ok) throw new Error("Delete operation failed");

        showToast("Sale transaction deleted permanently.", "success");
        closeDeleteModal();
        refreshDashboard();

    } catch (err) {
        showToast(`Deletion error: ${err.message}`, "error");
        console.error(err);
    }
}

// --- Custom Toast Notifications system ---
function showToast(message, type = "success") {
    const container = document.getElementById("toast-container");
    const toast = document.createElement("div");
    toast.className = `toast toast-${type}`;

    let iconName = type === "success" ? "check-circle" : "alert-triangle";
    toast.innerHTML = `
        <i data-lucide="${iconName}"></i>
        <span>${message}</span>
    `;

    container.appendChild(toast);
    lucide.createIcons();

    // Auto dismiss after 3.5s
    setTimeout(() => {
        toast.style.opacity = "0";
        setTimeout(() => {
            toast.remove();
        }, 300);
    }, 3500);
}
