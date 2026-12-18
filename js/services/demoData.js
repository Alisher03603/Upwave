
/* ==============================
   ТЕКУЩИЙ ПОЛЬЗОВАТЕЛЬ
============================== */

export const currentUser = {
    id: 1,
    name: "Alisher",
    username: "alisher",
    avatar: "A",
    bio: "",
    status: "online",
    createdAt: "2026-12-15"
};


/* ==============================
   ПОЛЬЗОВАТЕЛИ
============================== */

export const users = [
    {
        id: 1,
        name: "Alisher",
        username: "alisher",
        avatar: "A",
        bio: "",
        status: "online",
        createdAt: "2026-12-15"
    },
    {
        id: 2,
        name: "Марат",
        username: "marat",
        avatar: "M",
        bio: "",
        status: "offline",
        createdAt: "2026-12-15"
    },
    {
        id: 3,
        name: "Али",
        username: "ali",
        avatar: "А",
        bio: "",
        status: "offline",
        createdAt: "2026-12-15"
    }
];


/* ==============================
   ЧАТЫ
============================== */

export const chats = [
    {
        id: 1,
        name: "Марат",
        avatar: "M",
        status: "был недавно",
        lastMessage: "Как дела?",
        time: "20:45",
        messages: [
            {
                author: "Марат",
                text: "Привет! Как дела?",
                time: "20:42",
                own: false
            },
            {
                author: "Alisher",
                text: "Всё отлично, работаю над Upwave.",
                time: "20:43",
                own: true
            },
            {
                author: "Марат",
                text: "Как дела?",
                time: "20:45",
                own: false
            }
        ]
    },
    {
        id: 2,
        name: "Друзья",
        avatar: "Д",
        status: "3 участника",
        lastMessage: "Сегодня играем?",
        time: "19:30",
        messages: [
            {
                author: "Али",
                text: "Сегодня играем?",
                time: "19:30",
                own: false
            }
        ]
    },
    {
        id: 3,
        name: "Minecraft",
        avatar: "M",
        status: "Группа",
        lastMessage: "Сервер скоро откроется",
        time: "18:15",
        messages: [
            {
                author: "Alisher",
                text: "Сервер скоро откроется.",
                time: "18:15",
                own: true
            }
        ]
    }
];
