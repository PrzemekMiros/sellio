<?php
if (!defined('_PS_VERSION_')) { exit; }

function upgrade_module_1_1_4($module)
{
    return $module->installOrderQueue();
}
