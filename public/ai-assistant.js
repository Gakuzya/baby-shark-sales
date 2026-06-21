// AI Chatbot Assistant for Baby Shark Sales Tracker
// Provides client-side smart responses for diaper sizes, site usage, calculations, and connection issues.

class AIAssistant {
  constructor() {
    this.knowledgeBase = [
      {
        keywords: ['размер', 'килограмм', 'вес', 'кг', 'размеры'],
        answer: `👶 <b>Размеры подгузников и трусиков Baby Shark:</b><br>
        • <b>NB:</b> новорожденные (2-5 кг)<br>
        • <b>S:</b> малый (4-8 кг)<br>
        • <b>M:</b> средний (6-11 кг)<br>
        • <b>L:</b> макси (9-14 кг)<br>
        • <b>XL:</b> юниор (10-20 / 12-20 кг)<br>
        • <b>XXL / 2XL:</b> крупный (15+ кг)<br>
        • <b>XXXL / 3XL:</b> очень крупный (18+ кг)<br><br>
        Вы можете добавить новые размеры во вкладке <b>"Склад"</b> через кнопку <b>"+ Новый Товар"</b>.`
      },
      {
        keywords: ['как продать', 'продажа', 'продать', 'сделать продажу', 'сделка'],
        answer: `💸 <b>Как оформить продажу подгузников одной рукой:</b><br>
        1. Войдите во вкладку <b>"Склад"</b> (иконка коробки снизу).<br>
        2. Найдите нужный размер на карточке.<br>
        3. Нажмите большую кнопку <b>"[$ Продать]"</b>.<br>
        4. Введите количество с помощью быстрых кнопок <code>+1</code>, <code>+5</code>.<br>
        5. Выберите способ оплаты (Наличные, Карта или В долг).<br>
        6. Нажмите <b>"Подтвердить продажу"</b>. Всё готово! Карточка обновится автоматически.`
      },
      {
        keywords: ['как закуп', 'закуп', 'закупить', 'купить', 'поставка', 'добавить товар'],
        answer: `📦 <b>Как оформить закуп (поставку товара):</b><br>
        1. Перейдите во вкладку <b>"Склад"</b>.<br>
        2. На карточке товара нажмите синюю кнопку <b>"[+ Закуп]"</b>.<br>
        3. Укажите количество (пользуйтесь <code>+1</code>, <code>+5</code>, чтобы не открывать клавиатуру).<br>
        4. Проверьте цену закупа и нажмите <b>"Подтвердить закуп"</b>.<br>
        Цена закупа обновится, а остаток на складе увеличится.`
      },
      {
        keywords: ['долг', 'в долг', 'долги', 'клиент', 'покупатель', 'алия', 'соседка'],
        answer: `📝 <b>Учет долгов и клиентов:</b><br>
        • Когда вы делаете продажу с типом оплаты <b>"В долг"</b>, обязательно укажите имя клиента (например: <i>"Алия соседка"</i>).<br>
        • Сумма долга автоматически запишется на этого клиента.<br>
        • Посмотреть список должников можно во вкладке <b>"Контакты/Долги"</b> (иконка людей).<br>
        • Там же можно погасить долг кнопкой <b>"Закрыть долг"</b> или записать контакты клиента.`
      },
      {
        keywords: ['отчет', 'смена', 'отчет за смену', 'ватсап', 'телеграм', 'отправить'],
        answer: `📊 <b>Формирование отчета за смену:</b><br>
        1. Откройте вкладку <b>"Дашборд"</b> (иконка дома).<br>
        2. Прокрутите вниз и нажмите кнопку <b>"Сформировать отчет за смену"</b>.<br>
        3. Система сгенерирует текст отчета (продажи, расходы, касса, чистая прибыль) и предложит скопировать его или сразу поделиться в <b>WhatsApp/Telegram</b>.`
      },
      {
        keywords: ['ошибка', 'отменить', 'вернуть', 'удалить', 'не то нажал', 'ошибся', 'отмена'],
        answer: `🔄 <b>Как исправить ошибку или удалить запись:</b><br>
        • На вкладке <b>"Дашборд"</b> внизу находится раздел <b>"История последних 10 действий"</b>.<br>
        • Если вы случайно записали не ту продажу или закуп, найдите её в списке и нажмите красную кнопку <b>"Удалить" (крестик)</b>.<br>
        • Баланс кассы и остатки на складе автоматически вернутся в прежнее состояние!`
      },
      {
        keywords: ['облако', 'supabase', 'база данных', 'супабейз', 'сохранить', 'синхронизация', 'настройки'],
        answer: `☁️ <b>Подключение облака (Supabase) для синхронизации:</b><br>
        1. Зарегистрируйтесь на сайте <a href="https://supabase.com" target="_blank" class="text-sky-600 underline">supabase.com</a> и создайте проект.<br>
        2. Перейдите во вкладку <b>"Админка"</b> (доступна администраторам) в боковом меню.<br>
        3. Скопируйте SQL-код из файла <code>supabase_setup.sql</code> и выполните его в SQL Editor в панели управления Supabase.<br>
        4. Вставьте ваш <b>Supabase URL</b> и <b>Anon Key</b> в форму интеграции и нажмите "Сохранить настройки".<br>
        5. После подключения вы сможете выгрузить локальные данные в облако.<br><br>
        🔧 <b>Настройки интерфейса продавца</b> (темная тема, быстрые кнопки, способ оплаты по умолчанию) теперь открываются по клику на иконку шестеренки <code>⚙️</code> рядом с вашей почтой внизу бокового меню (или кнопке "Опции" на мобильном).`
      },
      {
        keywords: ['привет', 'здравствуйте', 'ку', 'hi', 'hello', 'кто ты', 'помоги'],
        answer: `🦈 <b>Привет! Я ИИ-помощник Baby Shark Sales!</b> 🍼<br>
        Я помогаю молодым мамам вести бизнес со смартфона одной рукой.<br><br>
        <b>Чем я могу помочь?</b><br>
        • Рассказать, как оформлять продажи/закупы<br>
        • Показать таблицу размеров подгузников<br>
        • Объяснить, как вести учет долгов клиентов<br>
        • Помочь с экспортом отчетов и настройкой облака<br><br>
        Просто напишите ваш вопрос или нажмите на быструю подсказку ниже!`
      }
    ];

    this.defaultAnswer = `🦈 Извините, я не совсем понял ваш вопрос. 🍼<br><br>
    Вы можете спросить меня про <b>размеры</b>, <b>как продать товар</b>, <b>как настроить долги</b> или <b>как подключить Supabase</b>.<br><br>
    Если у вас возникла техническая проблема, нажмите кнопку <b>"Связаться с разработчиком"</b> под окном чата — создатель сайта поможет вам напрямую через Telegram или WhatsApp! 💬`;
  }

  // Get response based on natural text matching keywords
  getResponse(userMessage) {
    const text = userMessage.toLowerCase().trim();
    
    // Check keyword matches
    for (const item of this.knowledgeBase) {
      const match = item.keywords.some(kw => text.includes(kw));
      if (match) {
        return item.answer;
      }
    }
    
    return this.defaultAnswer;
  }
}

// Global Chat UI Controller
class ChatController {
  constructor() {
    this.ai = new AIAssistant();
    this.isOpen = false;
    this.messages = [];
  }

  init() {
    this.chatWidget = document.getElementById('chat-widget');
    this.chatToggle = document.getElementById('chat-toggle');
    this.chatClose = document.getElementById('chat-close');
    this.chatForm = document.getElementById('chat-form');
    this.chatInput = document.getElementById('chat-input');
    this.chatMessages = document.getElementById('chat-messages');
    this.chatSuggestions = document.getElementById('chat-suggestions');

    if (!this.chatWidget) return;

    // Bind event listeners
    this.chatToggle.addEventListener('click', () => this.toggleChat());
    this.chatClose.addEventListener('click', () => this.toggleChat(false));
    
    this.chatForm.addEventListener('submit', (e) => {
      e.preventDefault();
      this.handleSendMessage();
    });

    // Handle suggestion clicks
    this.chatSuggestions.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (btn) {
        const text = btn.innerText;
        this.chatInput.value = text;
        this.handleSendMessage();
      }
    });

    // Add welcome message
    this.addMessage('system', `🦈 Привет! Я ИИ-помощник Baby Shark Sales! Рад помочь вам. Задайте любой вопрос или выберите подсказку ниже. 🍼`);
  }

  toggleChat(forceState) {
    this.isOpen = forceState !== undefined ? forceState : !this.isOpen;
    if (this.isOpen) {
      this.chatWidget.classList.remove('hidden');
      this.chatWidget.classList.add('flex');
      // Scroll to bottom on open
      setTimeout(() => {
        this.chatMessages.scrollTop = this.chatMessages.scrollHeight;
      }, 50);
    } else {
      this.chatWidget.classList.add('hidden');
      this.chatWidget.classList.remove('flex');
    }
  }

  addMessage(sender, text) {
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    this.messages.push({ sender, text, time });
    
    const messageEl = document.createElement('div');
    messageEl.className = `flex flex-col max-w-[85%] rounded-2xl p-3 text-sm ${
      sender === 'user' 
        ? 'self-end bg-sky-600 text-white rounded-br-none' 
        : 'chat-bot-bubble self-start bg-sky-50 text-slate-800 border border-sky-100 rounded-bl-none'
    }`;
    
    messageEl.innerHTML = `
      <div>${text}</div>
      <span class="text-[10px] mt-1 self-end ${sender === 'user' ? 'text-sky-200' : 'text-slate-400'}">${time}</span>
    `;

    // Wrapper to align left/right
    const wrapper = document.createElement('div');
    wrapper.className = `flex w-full ${sender === 'user' ? 'justify-end' : 'justify-start'} mb-2.5 animate-slide-up`;
    wrapper.appendChild(messageEl);
    
    this.chatMessages.appendChild(wrapper);
    this.chatMessages.scrollTop = this.chatMessages.scrollHeight;
  }

  async handleSendMessage() {
    const text = this.chatInput.value.trim();
    if (!text) return;

    // 1. Add User Message
    this.addMessage('user', text);
    this.chatInput.value = '';

    // 2. Add Typing Indicator
    const typingWrapper = this.showTypingIndicator();

    // 3. Prepare payload for the server
    const apiMessages = this.messages
      .filter(m => m.sender !== 'system')
      .map(m => ({
        role: m.sender === 'user' ? 'user' : 'assistant',
        content: m.text
      }));

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ messages: apiMessages })
      });

      typingWrapper.remove();

      if (response.ok) {
        const data = await response.json();
        this.addMessage('ai', data.response);
      } else {
        // Fallback to local rule-based assistant
        console.warn('AI Assistant API returned non-OK status, falling back to local database.');
        const aiResponse = this.ai.getResponse(text);
        this.addMessage('ai', aiResponse);
      }
    } catch (e) {
      typingWrapper.remove();
      console.warn('AI Assistant communication failed, falling back to local database.', e);
      const aiResponse = this.ai.getResponse(text);
      this.addMessage('ai', aiResponse);
    }
  }

  showTypingIndicator() {
    const wrapper = document.createElement('div');
    wrapper.className = 'flex w-full justify-start mb-2.5';
    
    const indicator = document.createElement('div');
    indicator.className = 'flex items-center space-x-1 bg-sky-50 border border-sky-100 rounded-2xl rounded-bl-none p-3 max-w-[80%]';
    indicator.innerHTML = `
      <span class="w-1.5 h-1.5 bg-sky-400 rounded-full animate-bounce" style="animation-delay: 0.1s"></span>
      <span class="w-1.5 h-1.5 bg-sky-400 rounded-full animate-bounce" style="animation-delay: 0.2s"></span>
      <span class="w-1.5 h-1.5 bg-sky-400 rounded-full animate-bounce" style="animation-delay: 0.3s"></span>
    `;
    
    wrapper.appendChild(indicator);
    this.chatMessages.appendChild(wrapper);
    this.chatMessages.scrollTop = this.chatMessages.scrollHeight;
    
    return wrapper;
  }
}

// Instantiate global chatbot controller
window.chatController = new ChatController();
