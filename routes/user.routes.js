const express = require('express');
const router = express.Router();
const User = require('../models/User');
const Filial = require('../models/Filial');
const jwt = require("jsonwebtoken")
const config = require("config")
const mongoose = require('mongoose'); // Добавьте эту строку для импорта mongoose


router.get('/users', async (req, res) => {
  const page = parseInt(req.query.page) || 1;
  const limit = parseInt(req.query.limit) || 100;
  const sortByDate = req.query.sortByDate || 'latest';
  const searchQuery = req.query.search || '';
  const sortByActivity = req.query.sortByActivity === 'true';
  const filterByRole = req.query.filterByRole || '';
  const filterByFilial = req.query.filterByFilial || ''; // Новый фильтр по филиалу
  const invoiceStatus = req.query.invoiceStatus || 'all'; // Новый фильтр по статусу счета

  try {
    const startIndex = (page - 1) * limit;
    let query = {};

    // Поиск по имени, фамилии или номеру телефона
    if (searchQuery) {
      const parsedQuery = parseInt(searchQuery);
      if (!isNaN(parsedQuery)) {
        query.phone = parsedQuery;
      } else {
        query.$or = [
          { name: { $regex: new RegExp(searchQuery, 'i') } },
          { surname: { $regex: new RegExp(searchQuery, 'i') } }
        ];
      }
    }

    // Фильтрация по роли
    if (filterByRole) {
      query.role = filterByRole;
    }

    // Фильтрация по филиалу
    if (filterByFilial) {
      query.selectedFilial = filterByFilial;
    }

    // Настройки сортировки
    let sortOptions = {};
    if (sortByDate === 'latest') {
      sortOptions.createdAt = -1;
    } else if (sortByDate === 'oldest') {
      sortOptions.createdAt = 1;
    }

    // Выполняем запрос к базе данных с сортировкой, фильтрацией и пагинацией
    let users = await User.find(query)
      .sort(sortOptions)
      .limit(limit)
      .skip(startIndex)
      .lean();

    // Фильтрация по статусу счета
    if (invoiceStatus !== 'all') {
      // Используем только пользователей с инвойсами, чтобы проверить их статус
      users = users.filter(user => {
        const hasPendingInvoice = user.invoices?.some(invoice => invoice.status === 'pending');
        const hasPaidInvoice = user.invoices?.some(invoice => invoice.status === 'paid');

        if (invoiceStatus === 'pending') {
          return hasPendingInvoice; // Показываем только пользователей с неоплаченными счетами
        } else if (invoiceStatus === 'paid') {
          return hasPaidInvoice; // Показываем только пользователей с оплаченными счетами
        }
        return false; // Если счет не соответствует ни одному статусу
      });
    }

    // Подсчет количества закладок и архивных записей для каждого пользователя
    const usersWithCounts = users.map(user => ({
      ...user,
      bookmarkCount: (user.bookmarks || []).length,
      archiveCount: (user.archive || []).length,
      totalActivity: (user.bookmarks || []).length + (user.archive || []).length
    }));

    // Фильтрация по активности
    if (sortByActivity) {
      usersWithCounts.sort((a, b) => b.totalActivity - a.totalActivity);
    }

    // Подсчитываем общее количество пользователей после фильтрации по счетам
    const totalCount = usersWithCounts.length;

    // Пагинация уже после фильтрации по счетам
    const paginatedUsers = usersWithCounts.slice(startIndex, startIndex + limit);

    res.json({
      totalCount,
      currentPage: page,
      totalPages: Math.ceil(totalCount / limit),
      users: paginatedUsers
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Ошибка сервера' });
  }
});


router.get('/referrals', async (req, res) => {
  try {
    // Получаем токен из заголовка запроса или из cookies, где он может быть хранится
    const token = req.headers.authorization.split(' ')[1] || req.cookies.token;

    // Если токен не найден, отправляем ошибку
    if (!token) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    // Расшифровываем токен, чтобы получить идентификатор пользователя
    const decodedToken = jwt.verify(token, config.get('secretKey'));

    console.log(decodedToken)
    const referrals = await User.find({ referrer: decodedToken.id }); // Поиск пользователей с этим referrer

    res.status(200).json(referrals); // Возвращаем список найденных пользователей
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Ошибка при получении рефералов' });
  }
});


// Роут для обновления бонусного процента пользователя
router.post('/:userId/updateBonusPercentage', async (req, res) => {
  const { userId } = req.params;
  const { referralBonusPercentage } = req.body;

  if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({ message: 'Неверный формат идентификатора пользователя' });
  }

  if (referralBonusPercentage == null || referralBonusPercentage < 0) {
      return res.status(400).json({ message: 'Неверный процент бонуса' });
  }

  try {
      const user = await User.findById(userId);

      if (!user) {
          return res.status(404).json({ message: 'Пользователь не найден' });
      }

      user.referralBonusPercentage = referralBonusPercentage;
      await user.save();

      return res.status(200).json({ message: 'Процент бонуса пользователя успешно обновлен' });
  } catch (error) {
      console.error('Ошибка при обновлении процента бонуса пользователя:', error.message);
      return res.status(500).json({ message: 'Произошла ошибка при обновлении процента бонуса' });
  }
});



// Получение бонусного процента пользователя
router.get('/api/user/:userId/bonusPercentage', async (req, res) => {
  const { userId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({ message: 'Неверный ID пользователя' });
  }

  try {
      const user = await User.findById(userId);
      if (!user) {
          return res.status(404).json({ message: 'Пользователь не найден' });
      }

      res.status(200).json({ referralBonusPercentage: user.referralBonusPercentage });
  } catch (error) {
      res.status(500).json({ message: 'Ошибка при получении процента бонуса пользователя' });
  }
});

// Обновление бонусного процента пользователя
router.post('/api/user/:userId/updateBonusPercentage', async (req, res) => {
  const { userId } = req.params;
  const { referralBonusPercentage } = req.body;

  if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({ message: 'Неверный ID пользователя' });
  }

  try {
      const user = await User.findById(userId);
      if (!user) {
          return res.status(404).json({ message: 'Пользователь не найден' });
      }

      user.referralBonusPercentage = referralBonusPercentage;
      await user.save();

      res.status(200).json({ message: 'Процент бонуса пользователя успешно обновлен' });
  } catch (error) {
      res.status(500).json({ message: 'Ошибка при обновлении процента бонуса пользователя' });
  }
});



// Роут для обновления личного тарифа пользователя
router.post('/:userId/updatePersonalRate', async (req, res) => {
  const { userId } = req.params;
  const { personalRate } = req.body;

  if (!mongoose.Types.ObjectId.isValid(userId)) {
    return res.status(400).json({ message: 'Неверный формат идентификатора пользователя' });
  }

  try {
    const user = await User.findById(userId);

    if (!user) {
      return res.status(404).json({ message: 'Пользователь не найден' });
    }

    user.personalRate = personalRate; // Добавляем или обновляем личный тариф пользователя
    await user.save();

    return res.status(200).json({ message: 'Личный тариф пользователя успешно обновлен' });
  } catch (error) {
    console.error('Ошибка при обновлении личного тарифа пользователя:', error.message);
    return res.status(500).json({ message: 'Произошла ошибка при обновлении личного тарифа' });
  }
});

router.put('/update/:id', async (req, res) => {
  try {
    const { newPassword, filial } = req.body;
    const updateData = {};

    if (newPassword) {
      if (newPassword.length < 4 || newPassword.length > 20) {
        return res.status(400).json({ message: "Пароль должен содержать от 4 до 20 символов" });
      }
      updateData.password = newPassword;
    }

    if (filial) {
      // Находим филиал по ID
      const selectedFilial = await Filial.findById(filial);
      if (!selectedFilial) {
        return res.status(404).json({ message: "Филиал не найден" });
      }

      // Увеличиваем счетчик пользователей в филиале
      const newUserCount = (selectedFilial.userCount || 0) + 1;
      await Filial.findByIdAndUpdate(filial, { userCount: newUserCount });

      // Генерируем новый personalId
      const personalId = `${selectedFilial.filialId}${String(newUserCount).padStart(2, '0')}`;

      // Обновляем данные пользователя
      updateData.filial = filial; // ID филиала
      updateData.selectedFilial = selectedFilial.filialText; // Название филиала
      updateData.personalId = personalId;
    }

    // Обновляем пользователя
    const user = await User.findByIdAndUpdate(req.params.id, updateData, { new: true });

    if (!user) {
      return res.status(404).json({ message: "Пользователь не найден" });
    }

    return res.json({ message: "Данные успешно обновлены", user });
  } catch (error) {
    console.error("Ошибка при обновлении:", error);
    return res.status(500).json({ message: "Ошибка сервера" });
  }
});


// ✅ POST /api/user/:id/invoice — создать счёт
router.post('/:id/invoice', async (req, res) => {
  try {
    const { itemCount, totalWeight, totalAmount, date } = req.body;
    const newInvoice = {
      itemCount,
      totalWeight,
      totalAmount,
      date,
      status: 'pending',
      createdAt: new Date(),
      updatedAt: new Date()
    };

    const user = await User.findById(req.params.id);
    user.invoices.unshift(newInvoice); // Добавляем в начало
    await user.save();

    res.status(200).json({ message: 'Счёт успешно добавлен', invoice: newInvoice });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Ошибка при создании счёта' });
  }
});

// ✅ PUT /api/user/:id/invoice/:invoiceId — редактировать счёт
router.put('/:id/invoice/:invoiceId', async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    const invoice = user.invoices.id(req.params.invoiceId);

    if (!invoice) return res.status(404).json({ message: 'Счёт не найден' });

    Object.assign(invoice, req.body);
    invoice.updatedAt = new Date();

    await user.save();

    res.status(200).json({ message: 'Счёт обновлён', invoice });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Ошибка при обновлении счёта' });
  }
});

// ✅ DELETE /api/user/:id/invoice/:invoiceId — удалить счёт
router.delete('/:id/invoice/:invoiceId', async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    user.invoices = user.invoices.filter(inv => inv._id.toString() !== req.params.invoiceId);

    await user.save();

    res.status(200).json({ message: 'Счёт удалён' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Ошибка при удалении счёта' });
  }
});

// ✅ PUT /api/user/:id/invoice/:invoiceId/pay — отметить как оплаченный
router.put('/:id/invoice/:invoiceId/pay', async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    const invoice = user.invoices.id(req.params.invoiceId);

    if (!invoice) return res.status(404).json({ message: 'Счёт не найден' });

    invoice.status = 'paid';
    invoice.updatedAt = new Date();

    await user.save();

    res.status(200).json({ message: 'Счёт отмечен как оплаченный' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Ошибка при оплате счёта' });
  }
});

// Удаление пользователя по id
router.delete("/delete/:id", async (req, res) => {
  try {
    const user = await User.findByIdAndDelete(req.params.id);
    if (!user) return res.status(404).json({ message: "Пользователь не найден" });
    return res.json({ message: "Пользователь удалён" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Ошибка сервера" });
  }
});



module.exports = router;
