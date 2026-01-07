// interactive.js - 对应 Tab 3 (基于 main1 的逻辑，已新增图例)

(function() {
    let svg, g, simulation, legendContainer; // 新增：声明图例容器变量
    let nodes = [];
    let links = [];
    let width, height;
    const containerId = "#interactive-container";
    
    // 初始化函数
    window.initInteractive = async function() {
        const container = document.querySelector(containerId);
        width = container.clientWidth;
        height = container.clientHeight;

        if (svg) svg.remove(); // 防止重复创建
        // 新增：如果已有图例，先删除（避免重复创建）
        if (legendContainer) legendContainer.remove();

        svg = d3.select(containerId).append("svg")
            .attr("width", width)
            .attr("height", height)
            .call(d3.zoom().on("zoom", (event) => {
                g.attr("transform", event.transform);
            }));

        g = svg.append("g");
        
        // 颜色映射
        const colorScale = d3.scaleOrdinal(d3.schemeCategory10);

        // 新增：1. 创建图例容器（右上角，半透明白色风格，适配页面）
        legendContainer = d3.select(containerId)
            .append("div")
            .attr("class", "interactive-legend")
            .style("position", "absolute")
            .style("top", "20px")
            .style("right", "20px")
            .style("z-index", "100") // 层级高于图谱，不被遮挡
            .style("background", "rgba(255, 255, 255, 0.9)") // 半透明白色
            .style("padding", "12px 15px")
            .style("border-radius", "8px")
            .style("box-shadow", "0 2px 8px rgba(0,0,0,0.1)")
            .style("max-height", "60vh") // 最大高度限制，超出滚动
            .style("overflow-y", "auto")
            .style("font-size", "14px");

        // 新增：2. 图例标题
        legendContainer.append("div")
            .text("种族颜色对应表")
            .style("margin-bottom", "10px")
            .style("border-bottom", "1px solid #eee")
            .style("padding-bottom", "6px")
            .style("color", "#2c3e50")
            .style("font-weight", "600");

        simulation = d3.forceSimulation(nodes)
            .force("link", d3.forceLink(links).id(d => d.id).distance(100))
            .force("charge", d3.forceManyBody().strength(-300))
            .force("center", d3.forceCenter(width / 2, height / 2))
            .force("collide", d3.forceCollide().radius(30));

        // 请求初始节点 (钢铁侠 tonys)
        try {
            const response = await fetch("/init/tonys");
            const data = await response.json();
            
            nodes = data.nodes;
            links = data.links;
            
            if (nodes.length > 0) {
                nodes[0].fx = width / 2;
                nodes[0].fy = height / 2;
            }
            // 新增：3. 初始化图例（首次加载节点后调用）
            updateLegend(colorScale); 
            updateGraph(colorScale); // 修改：传入colorScale，避免闭包问题
        } catch (e) {
            console.error("Tab 3 Init Error:", e);
        }

        // 核心更新逻辑（修改：接收colorScale参数）
        function updateGraph(colorScale) {
            const link = g.selectAll(".link")
                .data(links, d => d.source.id + "-" + d.target.id)
                .join("line")
                .attr("class", "link");

            const node = g.selectAll(".node")
                .data(nodes, d => d.id)
                .join(enter => {
                    const nodeG = enter.append("g")
                        .attr("class", "node")
                        .call(d3.drag()
                            .on("start", dragstarted)
                            .on("drag", dragged)
                            .on("end", dragended));

                    nodeG.append("circle")
                        .attr("r", 0)
                        .attr("fill", d => d.status === 'deceased' ? '#555' : colorScale(d.species))
                        .transition().duration(500).attr("r", 20);

                    nodeG.append("text")
                        .attr("dy", 30)
                        .attr("text-anchor", "middle")
                        .text(d => d.name);
                    
                    // 双击展开
                    nodeG.on("dblclick", (event, d) => handleNodeClick(event, d, colorScale)); // 修改：传入colorScale
                    return nodeG;
                });

            simulation.nodes(nodes).on("tick", () => {
                link
                    .attr("x1", d => d.source.x)
                    .attr("y1", d => d.source.y)
                    .attr("x2", d => d.target.x)
                    .attr("y2", d => d.target.y);
                node.attr("transform", d => `translate(${d.x},${d.y})`);
            });

            simulation.force("link").links(links);
            simulation.alpha(1).restart();
        }

        // 点击展开逻辑（修改：接收colorScale参数）
        async function handleNodeClick(event, d, colorScale) {
            delete d.fx; delete d.fy; // 解锁位置
            try {
                const res = await fetch(`/expand/${d.id}`);
                const newData = await res.json();
                
                const existingIds = new Set(nodes.map(n => n.id));
                let hasNew = false;

                newData.nodes.forEach(n => {
                    if (!existingIds.has(n.id)) {
                        n.x = d.x; n.y = d.y; // 从父节点弹出
                        nodes.push(n);
                        hasNew = true;
                    }
                });

                const linkSet = new Set(links.map(l => `${l.source.id}-${l.target.id}`));
                newData.links.forEach(l => {
                    // 简单去重：避免重复添加相同链接
                    const linkKey = `${l.source}-${l.target}`;
                    const reverseKey = `${l.target}-${l.source}`;
                    if (!linkSet.has(linkKey) && !linkSet.has(reverseKey)) {
                        links.push(l);
                        linkSet.add(linkKey);
                    }
                });
                
                if (hasNew) {
                    updateGraph(colorScale);
                    // 新增：4. 展开新节点后，更新图例（添加新种族）
                    updateLegend(colorScale); 
                }
                
            } catch (error) { console.error(error); }
        }

        // 新增：5. 图例更新核心函数（处理种族项的增删，与颜色映射同步）
        function updateLegend(colorScale) {
            // 提取不重复的种族（按首次出现顺序，与颜色映射一致）
            const uniqueSpecies = [...new Set(nodes.map(d => d.species))];
            
            // 1. 移除现有种族项（避免重复）
            legendContainer.selectAll(".legend-species-item").remove();
            
            // 2. 添加种族-颜色对应项
            uniqueSpecies.forEach(species => {
                const item = legendContainer.append("div")
                    .attr("class", "legend-species-item")
                    .style("display", "flex")
                    .style("align-items", "center")
                    .style("gap", "8px")
                    .style("margin", "6px 0");

                // 颜色块
                item.append("div")
                    .style("width", "16px")
                    .style("height", "16px")
                    .style("border-radius", "4px")
                    .style("background", colorScale(species));

                // 种族名称
                item.append("div")
                    .text(species)
                    .style("color", "#34495e")
                    .style("white-space", "nowrap"); // 防止种族名换行
            });

            // 3. 添加已故角色说明项（固定在图例底部）
            legendContainer.selectAll(".legend-deceased-item").remove();
            const deceasedItem = legendContainer.append("div")
                .attr("class", "legend-deceased-item")
                .style("display", "flex")
                .style("align-items", "center")
                .style("gap", "8px")
                .style("margin-top", "10px")
                .style("padding-top", "8px")
                .style("border-top", "1px dashed #eee");

            // 已故角色颜色块
            deceasedItem.append("div")
                .style("width", "16px")
                .style("height", "16px")
                .style("border-radius", "4px")
                .style("background", "#555");

            // 已故角色文字
            deceasedItem.append("div")
                .text("已故角色")
                .style("color", "#e74c3c") // 红色突出说明
                .style("font-weight", "500");
        }

        // 拖拽相关函数（无修改）
        function dragstarted(event, d) {
            if (!event.active) simulation.alphaTarget(0.3).restart();
            d.fx = d.x; d.fy = d.y;
        }
        function dragged(event, d) {
            d.fx = event.x; d.fy = event.y;
        }
        function dragended(event, d) {
            if (!event.active) simulation.alphaTarget(0);
        }
    };

    // 窗口大小调整（无修改）
    window.resizeInteractive = function() {
        if(svg) {
            const container = document.querySelector(containerId);
            const w = container.clientWidth;
            const h = container.clientHeight;
            svg.attr("width", w).attr("height", h);
            if(simulation) simulation.force("center", d3.forceCenter(w / 2, h / 2));
            simulation.alpha(0.3).restart();
        } else {
            window.initInteractive();
        }
    }

    // 页面加载后自动运行一次（无修改）
    window.addEventListener("load", () => {
        setTimeout(() => {
           // 依靠 index.html 的点击事件调用 resizeInteractive
        }, 500);
    });

})();