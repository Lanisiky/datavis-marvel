// ring_analysis.js - 对应 Tab 3 (双层环形图)
(function() {
    let myChart = null;
    let allNodes = [];
    let allLinks = [];
    
    // 6个固定颜色
    const FIXED_COLORS = ['#e74c3c', '#3498db', '#2ecc71', '#f39c12', '#9b59b6', '#1abc9c'];

    // DOM 元素引用容器
    let selects = [];

    // --- 核心初始化函数 (暴露给 window) ---
    window.initRingView = async function() {
        // 1. 获取 DOM 元素
        selects = [
            document.getElementById('ringChar1'), document.getElementById('ringChar2'),
            document.getElementById('ringChar3'), document.getElementById('ringChar4'),
            document.getElementById('ringChar5'), document.getElementById('ringChar6')
        ];
        const chartDom = document.getElementById('complex-chart');

        // 2. 初始化 ECharts
        if (myChart != null && myChart != "" && myChart != undefined) {
            myChart.dispose();
        }
        myChart = echarts.init(chartDom);
        myChart.showLoading();

        try {
            // 3. 获取数据 (独立获取，不依赖 Tab1)
            const [nRes, lRes] = await Promise.all([
                fetch('/api/all-nodes'),
                fetch('/api/all-rels')
            ]);
            allNodes = await nRes.json();
            allLinks = await lRes.json();

            // 4. 初始化下拉菜单
            initSelects();

            // 5. 渲染图表
            renderChart();

        } catch (error) {
            console.error("环形图数据加载失败:", error);
        } finally {
            myChart.hideLoading();
        }
    };

    // --- 辅助逻辑 ---

    function initSelects() {
        // 提取所有角色名并排序
        const charNames = [...new Set(allNodes.map(n => n.name))].sort((a, b) => a.localeCompare(b));
        const optionsHtml = charNames.map(c => `<option value="${c}">${c}</option>`).join('');

        // 填充6个选择框
        selects.forEach((sel, index) => {
            sel.innerHTML = optionsHtml;
            // 默认选中前6个不同的角色
            if (charNames[index]) sel.value = charNames[index];
            
            // 绑定事件
            sel.onchange = () => {
                if (validateRingChars()) {
                    renderChart();
                }
            };
        });
    }

    function validateRingChars() {
        selects.forEach(s => s.classList.remove('duplicate'));
        const values = selects.map(s => s.value);
        const counts = {};
        let hasError = false;

        values.forEach(v => counts[v] = (counts[v] || 0) + 1);
        
        selects.forEach(s => {
            if (counts[s.value] > 1) {
                s.classList.add('duplicate');
                hasError = true;
            }
        });
        return !hasError; // 如果有重复返回 false
    }

    // --- 数据处理与渲染 ---

    function prepareData() {
        // 获取当前选中的6个角色
        const selectedChars = selects.map(s => s.value);
        
        // 1. 计算所有角色的关联总数 (用于外圈大小)
        const charDegree = {};
        allNodes.forEach(n => charDegree[n.name] = 0);
        allLinks.forEach(l => {
            // 注意：这里需要处理 source/target 可能是对象也可能是ID的情况
            const sId = l.source.id || l.source;
            const tId = l.target.id || l.target;
            const sNode = allNodes.find(n => n.id === sId);
            const tNode = allNodes.find(n => n.id === tId);
            if (sNode) charDegree[sNode.name]++;
            if (tNode) charDegree[tNode.name]++;
        });

        // 外圈数据
        const outerData = selectedChars.map((name, i) => ({
            name: name,
            value: charDegree[name] || 0,
            itemStyle: { color: FIXED_COLORS[i % FIXED_COLORS.length] }
        }));

        // 内圈数据 (默认显示第一个角色的关系分布)
        const defaultChar = outerData[0].name;
        const innerData = calcRelationTypes(defaultChar);

        return { outerData, innerData, defaultChar };
    }

    function calcRelationTypes(charName) {
        const typeCounts = {};
        let total = 0;
        
        allLinks.forEach(l => {
            const sId = l.source.id || l.source;
            const tId = l.target.id || l.target;
            const sNode = allNodes.find(n => n.id === sId);
            const tNode = allNodes.find(n => n.id === tId);

            if (sNode?.name === charName || tNode?.name === charName) {
                const type = l.type || '未知';
                typeCounts[type] = (typeCounts[type] || 0) + 1;
                total++;
            }
        });

        return Object.entries(typeCounts).map(([type, count]) => ({
            name: type,
            value: count,
            ratio: total > 0 ? (count / total * 100).toFixed(1) + '%' : '0%'
        }));
    }

    function renderChart() {
        const { outerData, innerData, defaultChar } = prepareData();

        const option = {
        // --- 1. 标题配置：向右平移 ---
        title: {
            text: '角色关联强度与类型分析',
            // 【关键修改】向右移到 72%
            left: '72%',       
            top: '30%',        
            textAlign: 'left'  
        },

        tooltip: {
            trigger: 'item',
            formatter: params => {
                if (params.seriesIndex === 0) return `${params.name}<br>总关联: ${params.value}`;
                return `${params.name}<br>数量: ${params.value} (${params.data.ratio})`;
            }
        },

        // --- 2. 图例配置：向右平移 ---
        legend: {
            orient: 'vertical',
            // 【关键修改】必须与 title 保持对齐，改为 72%
            left: '72%',        
            top: '45%',         
            bottom: 'auto',     
            data: outerData.map(d => d.name)
        },

        series: [
            {
                name: '角色关联数',
                type: 'pie',
                radius: ['60%', '80%'],
                
                // --- 3. 环形图中心：向右平移 ---
                // 【关键修改】圆心移到 42% (原来是 30%)
                center: ['42%', '50%'],  
                
                label: { show: true, position: 'outside' },
                data: outerData
            },
            {
                name: '关系类型',
                type: 'pie',
                radius: ['30%', '50%'],
                
                // --- 3. 内圈中心：保持同步 ---
                // 【关键修改】同上，改为 42%
                center: ['42%', '50%'], 
                
                label: { show: true, formatter: '{b}: {c}' },
                data: innerData
            }
        ]
    };

        myChart.setOption(option);

        // 点击外圈切换内圈数据
        myChart.off('click');
        myChart.on('click', params => {
            if (params.seriesIndex === 0) {
                const newInner = calcRelationTypes(params.name);
                myChart.setOption({
                    series: [{}, { data: newInner }]
                });
            }
        });
    }

    // 窗口调整
    window.addEventListener('resize', () => {
        if (myChart) myChart.resize();
    });

})();