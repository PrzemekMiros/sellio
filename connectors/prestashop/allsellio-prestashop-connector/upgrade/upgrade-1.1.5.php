<?php
if (!defined('_PS_VERSION_')) { exit; }

function upgrade_module_1_1_5($module)
{
    if (!$module->installOrderQueue()) { return false; }
    $module->scheduleOrderDelivery();
    return true;
}
