<?php
if (!defined('_PS_VERSION_')) { exit; }

final class AllsellioOrderStatus
{
    public static function change($order, $state)
    {
        $result = array('id' => (string) $order->id, 'status' => (string) $order->getCurrentState());
        if ((int) $result['status'] === $state) { return $result; }
        $phase = 'transition';
        try {
            $history = new OrderHistory();
            $history->id_order = $order->id;
            $history->changeIdOrderState($state, $order);
            $phase = 'history';
            if (!$history->add()) { throw new RuntimeException('Order history insert returned false'); }
            Order::cleanHistoryCache();
            $phase = 'email';
            if (!$history->sendEmail($order)) { throw new RuntimeException('Status email returned false'); }
        } catch (Throwable $error) {
            PrestaShopLogger::addLog('Sellnexo order status: order=' . (int) $order->id . ' target=' . $state . ' phase=' . $phase . ' ' . get_class($error) . ': ' . $error->getMessage(), 3);
            // A hook/email can fail AFTER the order or stock has already changed.
            // Read the persisted status; never replay the transition automatically.
            $current = new Order((int) $order->id);
            if (!Validate::isLoadedObject($current) || (int) $current->getCurrentState() !== $state) {
                throw new RuntimeException('Nie potwierdzono zmiany statusu. Sprawdź zamówienie i logi PrestaShop przed ponowną próbą.');
            }
            $result['status'] = (string) $state;
            $result['warning'] = $phase === 'email'
                ? 'Status został zmieniony, ale PrestaShop nie potwierdził wysłania e-maila. Sprawdź logi sklepu; nie ponawiaj zmiany statusu.'
                : 'Status został zmieniony, ale PrestaShop zgłosił błąd dalszej obsługi. Sprawdź historię, stany magazynowe i logi sklepu; nie ponawiaj zmiany statusu.';
            return $result;
        }
        $current = new Order((int) $order->id);
        if (!Validate::isLoadedObject($current) || (int) $current->getCurrentState() !== $state) {
            throw new RuntimeException('Nie potwierdzono końcowego statusu zamówienia. Odczytaj zamówienie w PrestaShop przed ponowną próbą.');
        }
        $result['status'] = (string) $state;
        return $result;
    }
}
