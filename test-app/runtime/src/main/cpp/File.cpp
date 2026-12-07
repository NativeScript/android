/*
 * File.cpp
 *
 *  Created on: Jun 24, 2015
 *      Author: gatanasov
 */

#include "File.h"
#include "NativeScriptAssert.h"
#include <cerrno>
#include <climits>
#include <cstdlib>
#include <sstream>
#include <fstream>
#include <sys/mman.h>
#include <sys/stat.h>
#include <unistd.h>

using namespace std;

namespace tns {

void* File::ReadBinary(const string& filePath, int& length) {
    length = 0;

    auto file = fopen(filePath.c_str(), READ_BINARY);
    if (!file) {
        return nullptr;
    }

    fseek(file, 0, SEEK_END);
    auto size = ftell(file);
    if (size < 0 || size > INT_MAX) {
        fclose(file);
        return nullptr;
    }
    rewind(file);

    // A file truncated after the size was taken reads short; callers get all
    // of the file or nothing.
    uint8_t* data = new uint8_t[size];
    auto bytesRead = fread(data, sizeof(uint8_t), size, file);
    fclose(file);
    if (bytesRead != static_cast<size_t>(size)) {
        delete[] data;
        return nullptr;
    }

    length = static_cast<int>(size);
    return data;
}

const char* File::READ_BINARY = "rb";
}
