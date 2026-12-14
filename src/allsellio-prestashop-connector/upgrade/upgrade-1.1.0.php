<?php
if (!defined('_PS_VERSION_')) { exit; }
function upgrade_module_1_1_0($module)
{
    foreach (array('actionValidateOrder', 'actionOrderStatusPostUpdate', 'actionProductSave') as $hook) {
        $module->unregisterHook($hook);
    }
    return true;
}
