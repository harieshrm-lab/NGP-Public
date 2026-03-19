// In-memory Kanban board (no persistence on refresh by design)
(()=> {
  const lists = {
    backlog: document.getElementById('backlog'),
    inprogress: document.getElementById('inprogress'),
    completed: document.getElementById('completed')
  };

  let tasks = [];
  let dragSrcId = null;

  // Utilities
  const uid = ()=> Math.random().toString(36).slice(2,9);

  // Confetti simple implementation
  const confettiCanvas = document.getElementById('confetti');
  const ctx = confettiCanvas.getContext('2d');
  function resizeCanvas(){ confettiCanvas.width = innerWidth; confettiCanvas.height = innerHeight; }
  resizeCanvas(); addEventListener('resize', resizeCanvas);

  function popConfetti(x=innerWidth/2, y=innerHeight/3){
    const pieces = [];
    for(let i=0;i<80;i++){
      pieces.push({
        x, y,
        vx: (Math.random()-0.5)*8,
        vy: (Math.random()*-6)-2,
        size: 6+Math.random()*8,
        color: `hsl(${Math.floor(Math.random()*360)}deg 80% 60%)`,
        rot: Math.random()*360,
        vr: (Math.random()-0.5)*12,
        life: 80 + Math.random()*40
      });
    }
    let t = null;
    function draw(){
      ctx.clearRect(0,0,confettiCanvas.width, confettiCanvas.height);
      for(let i=pieces.length-1;i>=0;i--){
        const p = pieces[i];
        p.x += p.vx; p.y += p.vy; p.vy += 0.25; p.rot += p.vr; p.life--;
        ctx.save();
        ctx.translate(p.x,p.y);
        ctx.rotate(p.rot*Math.PI/180);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size/2, -p.size/2, p.size, p.size*0.6);
        ctx.restore();
        if(p.life<=0 || p.y > confettiCanvas.height+50) pieces.splice(i,1);
      }
      if(pieces.length) t = requestAnimationFrame(draw); else { ctx.clearRect(0,0,confettiCanvas.width,confettiCanvas.height); cancelAnimationFrame(t); }
    }
    draw();
  }

  // DOM helpers
  function createCard(task){
    const el = document.createElement('div');
    el.className = 'card';
    el.draggable = true;
    el.dataset.id = task.id;
    el.innerHTML = `
      <h4>${escapeHtml(task.title)}</h4>
      <p>${escapeHtml(task.details || '')}</p>
      <div class="meta">
        <span class="pill">${task.status}</span>
        ${task.deadline ? `<span class="pill deadline">Due: ${task.deadline}</span>` : ''}
      </div>
      <div class="actions">
        <button class="icon-btn edit" title="Edit">✎</button>
        <button class="icon-btn del" title="Delete">🗑</button>
      </div>
    `;
    el.addEventListener('dragstart', onDragStart);
    el.addEventListener('dragend', onDragEnd);
    el.querySelector('.del').addEventListener('click', ()=> removeTask(task.id));
    el.querySelector('.edit').addEventListener('click', ()=> openModal(task));
    return el;
  }

  function escapeHtml(s){ return String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;'); }

  function render(){
    // clear
    Object.values(lists).forEach(list=> list.innerHTML='');
    for(const t of tasks){
      const el = createCard(t);
      lists[t.status].appendChild(el);
    }
  }

  // Drag & Drop handlers
  function onDragStart(e){
    const id = e.target.dataset.id;
    dragSrcId = id;
    e.dataTransfer.setData('text/plain', id);
    e.target.classList.add('dragging');
  }
  function onDragEnd(e){
    e.target.classList.remove('dragging');
    dragSrcId = null;
  }
  window.allowDrop = function(e){
    e.preventDefault();
    const list = e.currentTarget;
    list.classList.add('over');
  }
  window.drop = function(e, status){
    e.preventDefault();
    const listEl = document.getElementById(status);
    listEl.classList.remove('over');
    const id = e.dataTransfer.getData('text/plain');
    const task = tasks.find(t=>t.id===id);
    if(!task) return;
    const prev = task.status;
    task.status = status;
    render();
    // confetti when moving from inprogress -> completed
    if(prev === 'inprogress' && status === 'completed'){
      popConfetti();
    }
  }

  // Task CRUD
  function addTask(data){
    const t = Object.assign({ id: uid() }, data);
    tasks.unshift(t);
    render();
    return t;
  }
  function removeTask(id){
    tasks = tasks.filter(t=>t.id!==id);
    render();
  }

  // Modal & form
  const modal = document.getElementById('modal');
  const addBtn = document.getElementById('addTaskBtn');
  const closeModalBtn = document.getElementById('closeModal');
  const cancelCreate = document.getElementById('cancelCreate');
  const form = document.getElementById('taskForm');
  const titleInput = document.getElementById('taskTitle');
  const detailsInput = document.getElementById('taskDetails');
  const deadlineInput = document.getElementById('taskDeadline');
  const statusSelect = document.getElementById('taskStatus');
  let editingId = null;

  function openModal(task){
    modal.classList.remove('hidden');
    if(task){
      editingId = task.id;
      document.getElementById('modalTitle').textContent = 'Edit Task';
      titleInput.value = task.title;
      detailsInput.value = task.details || '';
      deadlineInput.value = task.deadline || '';
      statusSelect.value = task.status || 'backlog';
    } else {
      editingId = null;
      document.getElementById('modalTitle').textContent = 'New Task';
      titleInput.value = '';
      detailsInput.value = '';
      deadlineInput.value = '';
      statusSelect.value = 'backlog';
    }
    setTimeout(()=> titleInput.focus(), 120);
  }
  function closeModal(){
    modal.classList.add('hidden');
    editingId = null;
  }

  addBtn.addEventListener('click', ()=> openModal());
  closeModalBtn.addEventListener('click', closeModal);
  cancelCreate.addEventListener('click', closeModal);
  modal.addEventListener('click', (e)=> { if(e.target===modal) closeModal(); });

  form.addEventListener('submit', (e)=>{
    e.preventDefault();
    const data = {
      title: titleInput.value.trim() || 'Untitled',
      details: detailsInput.value.trim(),
      deadline: deadlineInput.value || '',
      status: statusSelect.value || 'backlog'
    };
    if(editingId){
      const t = tasks.find(x=>x.id===editingId);
      Object.assign(t, data);
    } else {
      addTask(data);
    }
    closeModal();
  });

  // Reset board
  document.getElementById('resetBtn').addEventListener('click', ()=>{
    tasks = [];
    render();
  });

  // Setup drop listeners for columns
  Object.keys(lists).forEach(status=>{
    const node = lists[status];
    node.addEventListener('drop', (e)=> window.drop(e, status));
    node.addEventListener('dragleave', (e)=> e.currentTarget.classList.remove('over'));
  });

  // Seed example tasks (fun starter content)
  addTask({ title: 'Sketch UI vibe', details: 'Explore gradients, glass, and playful micro-interactions', deadline: '', status: 'backlog' });
  addTask({ title: 'Implement drag & drop', details: 'HTML5 drag events and drop zones', deadline: '', status: 'inprogress' });
  addTask({ title: 'Celebrate wins', details: 'Confetti on completion!', deadline: '', status: 'completed' });

  // allow clicking on column header to create quick task
  document.querySelectorAll('.column h2').forEach(h=>{
    h.addEventListener('dblclick', ()=> openModal());
  });

  // small accessibility: allow keyboard "n" to open new
  window.addEventListener('keydown', (e)=> { if(e.key==='n' && !modal.classList.contains('hidden')) return; if(e.key==='n') openModal(); });

})();

